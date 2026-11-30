// The first-ID ranges (docs/design/pick-query-service.md, section 3, step 1):
// while the full-screen 32-bit target is the pick source, the GPU writes a
// draw's first ID plus its local feature. This map turns that word into the
// pair the engine names a hit by, (draw slot, local feature), and it is the
// only reader of the word. Ranges are reused, first fit from a free list,
// once the slot hold lets them go (`slotHold.ts`), so the word doesn't wrap
// in a long session. Step 4b removes the ranges and this map with them.

/** The highest word a first-ID range may reach, exclusive: the 32-bit target's. */
export const FIRST_ID_LIMIT = 2 ** 32;

/** What a word the GPU wrote names: the draw slot and its local feature. */
export interface SlotFeature {
  readonly slot: number;
  readonly feature: number;
}

/** @internal A world's first-ID ranges: one per draw that has pick IDs. */
export class FirstIds {
  /** Live ranges, sorted by first ID: first, length and draw slot. */
  private readonly firsts: number[] = [];
  private readonly counts: number[] = [];
  private readonly slots: number[] = [];
  /** Free ranges below the high-water mark, sorted by first ID, never adjacent. */
  private readonly holeFirsts: number[] = [];
  private readonly holeCounts: number[] = [];
  private next = 1;
  private readonly limit: number;

  /** `limit`: the word ranges stay below (0 is no feature). */
  constructor(limit: number = FIRST_ID_LIMIT) {
    this.limit = limit;
  }

  /** One past the highest ID any live or free range holds: the word's high-water mark. */
  get highWater(): number {
    return this.next;
  }

  /** Live ranges. */
  get size(): number {
    return this.firsts.length;
  }

  /**
   * A range of `count` IDs for draw `slot`: the first free range it fits,
   * else past the high-water mark. 0 when no range fits below the limit:
   * the draw then has no pick IDs.
   */
  allocate(slot: number, count: number): number {
    const n = Math.max(1, Math.floor(count));
    let first = 0;
    for (let h = 0; h < this.holeFirsts.length; h++) {
      const size = this.holeCounts[h]!;
      if (size < n) {
        continue;
      }
      first = this.holeFirsts[h]!;
      if (size === n) {
        this.holeFirsts.splice(h, 1);
        this.holeCounts.splice(h, 1);
      } else {
        this.holeFirsts[h] = first + n;
        this.holeCounts[h] = size - n;
      }
      break;
    }
    if (first === 0) {
      if (this.next + n > this.limit) {
        return 0;
      }
      first = this.next;
      this.next += n;
    }
    const at = this.after(this.firsts, first);
    this.firsts.splice(at, 0, first);
    this.counts.splice(at, 0, n);
    this.slots.splice(at, 0, slot);
    return first;
  }

  /** The live range from `first` goes back to the free list. */
  free(first: number): void {
    const at = this.after(this.firsts, first) - 1;
    if (at < 0 || this.firsts[at] !== first) {
      return;
    }
    const n = this.counts[at]!;
    this.firsts.splice(at, 1);
    this.counts.splice(at, 1);
    this.slots.splice(at, 1);
    // Into the free list, joined to its neighbors.
    let h = this.after(this.holeFirsts, first);
    let start = first;
    let size = n;
    const before = h - 1;
    if (
      before >= 0 &&
      this.holeFirsts[before]! + this.holeCounts[before]! === start
    ) {
      start = this.holeFirsts[before]!;
      size += this.holeCounts[before]!;
      this.holeFirsts.splice(before, 1);
      this.holeCounts.splice(before, 1);
      h = before;
    }
    if (h < this.holeFirsts.length && this.holeFirsts[h] === start + size) {
      size += this.holeCounts[h]!;
      this.holeFirsts.splice(h, 1);
      this.holeCounts.splice(h, 1);
    }
    if (start + size === this.next) {
      this.next = start; // the top of the space: the mark comes down
      return;
    }
    this.holeFirsts.splice(h, 0, start);
    this.holeCounts.splice(h, 0, size);
  }

  /** What `word` names, or undefined (0, or no live range holds it). */
  lookup(word: number): SlotFeature | undefined {
    if (!(word > 0)) {
      return undefined;
    }
    const at = this.after(this.firsts, word) - 1;
    if (at < 0) {
      return undefined;
    }
    const first = this.firsts[at]!;
    if (word >= first + this.counts[at]!) {
      return undefined;
    }
    return { slot: this.slots[at]!, feature: word - first };
  }

  /** The index of the first entry of the sorted `list` greater than `value`. */
  private after(list: readonly number[], value: number): number {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]! <= value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
}
