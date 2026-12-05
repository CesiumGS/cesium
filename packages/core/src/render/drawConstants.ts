import { CpuTable } from "../scene/CpuTable.ts";
import { MirroredTable } from "../scene/MirroredTable.ts";
import type { RenderContext } from "../scene/RenderContext.ts";
import {
  BATCH_WORD,
  CASTER_MASK_WORD,
  CENTER_WORD,
  CLIP_BLOCK_WORD,
  COLOR_WORD,
  DEBUG_WORD,
  FLAGS_WORD,
  IMAGERY_FADE_WORD,
  IMAGERY_FROM_WORD,
  IMAGERY_SLICE_WORD,
  INSTANCE_COUNT_WORD,
  LIGHTS_SLICE_WORD,
  MATERIAL_INDEX_WORD,
  PLACEHOLDER_MASK_WORD,
  PLACEMENT_WORD,
  RADIUS_WORD,
  RECORD_WORDS,
  RecordFlags,
  rebasedStart,
  SKIRT_DEPTH_WORD,
  SKIRTS_OFF_SHIFT,
  TERRAIN_CLIP_WORD,
  TRANSITION_WORD,
  VIEW_MASK_WORD,
  writeDrawRecord,
  type DrawRecordData,
} from "./layout.ts";

/**
 * The per-draw constants seam (plan 5a's call 37): a world's draw records,
 * on the CPU and in their GPU table. Every write of a record goes through
 * this class, and the shaders read a record only through Slang
 * `drawRecord(index)` (cullTables.slang, surface.slang, raycast.slang).
 * A record's placement word points into the world's placements buffer
 * (scene/placementTable.ts), the per-draw data placements add.
 * Immediates or push constants, or another layout of the per-draw data,
 * would replace this class and that one function, not their callers
 * (docs/design/risks.md, "Bindless textures: not in the PoC, designed for in 2.0", "design for it; don't build it").
 *
 * The records are the layout's (`writeDrawRecord`, render/layout.ts): this
 * class changes no byte of them. It holds them on the CPU, renderer-neutral
 * (`WorldDraws.drawConstants`); each write logs its row for the device's
 * next copy (`CpuTable.mark`), and a device mirrors them through `createMirror`.
 * What else a change means to the world (its version, the views to draw
 * again) stays the world's.
 */
export class DrawConstants {
  private readonly table: CpuTable;

  constructor(capacity: number) {
    this.table = new CpuTable(RECORD_WORDS, capacity);
  }

  /** The records' words as unsigned integers, to read. */
  get u32(): ArrayLike<number> {
    return this.table.u32;
  }

  /** The records' words as floats, to read. */
  get f32(): ArrayLike<number> {
    return this.table.f32;
  }

  /** Rows on the CPU. */
  get rows(): number {
    return this.table.rows;
  }

  /** Room for rows below `count` on the CPU; true when it grew. */
  reserve(count: number): boolean {
    return this.table.reserve(count);
  }

  /** Logs a row for the device's next copy. */
  mark(index: number): void {
    this.table.mark(index);
  }

  /**
   * The records' GPU table (WebGPU's copy), `gpuRows` rows: made here, as
   * the records are this seam's alone. It drains the records' change log.
   */
  createMirror(ctx: RenderContext, gpuRows: number): MirroredTable {
    return new MirroredTable(ctx, "records", this.table, gpuRows);
  }

  /** Writes a whole record (`writeDrawRecord`). */
  write(index: number, data: DrawRecordData): void {
    writeDrawRecord(this.table.f32, this.table.u32, index, data);
    this.table.mark(index);
  }

  /** The draw's tint, linear RGBA (a missing component 1). */
  setColor(index: number, color: ArrayLike<number>): void {
    const o = index * RECORD_WORDS + COLOR_WORD;
    for (let i = 0; i < 4; i++) {
      this.table.f32[o + i] = color[i] ?? 1;
    }
    this.table.mark(index);
  }

  /**
   * The draw's debug-view data (`packTileDebug`; 0: none); true when it
   * changed. A tile's draws carry it for `View.debug`.
   */
  setDebug(index: number, word: number): boolean {
    return this.setWord(index, DEBUG_WORD, word);
  }

  /**
   * The draw's LOD transition start, seconds on the views' clock (`View.time`),
   * signed: positive, the draw is coming in; negative, going out; 0 for none.
   * True when it changed. A draw carries it while its tile transitions
   * (`View.lodTransitions`); `RecordFlags.ditherTransition` says how it shows.
   */
  setTransition(index: number, seconds: number): boolean {
    const f = this.table.f32;
    const at = index * RECORD_WORDS + TRANSITION_WORD;
    if (f[at] === Math.fround(seconds)) {
      return false;
    }
    f[at] = seconds;
    this.table.mark(index);
    return true;
  }

  /**
   * A watertight globe tile's skirts taken away by edge (`off`, a bit per
   * edge: west, south, east, north from the low bit), and the depth they
   * hang (`RecordFlags.skirtsOff`, `SKIRT_DEPTH_WORD`). True when it changed.
   */
  setSkirts(index: number, off: number, depth: number): boolean {
    const o = index * RECORD_WORDS;
    const u32 = this.table.u32;
    const f32 = this.table.f32;
    const flags = u32[o + FLAGS_WORD]!;
    const next =
      ((flags & ~RecordFlags.skirtsOff) | ((off & 0xf) << SKIRTS_OFF_SHIFT)) >>>
      0;
    if (flags === next && f32[o + SKIRT_DEPTH_WORD] === Math.fround(depth)) {
      return false;
    }
    u32[o + FLAGS_WORD] = next;
    f32[o + SKIRT_DEPTH_WORD] = depth;
    this.table.mark(index);
    return true;
  }

  /** `RecordFlags`; true when they changed. */
  setFlags(index: number, flags: number): boolean {
    return this.setWord(index, FLAGS_WORD, flags);
  }

  /** The views that draw the record, a bit each; true when it changed. */
  setViewMask(index: number, mask: number): boolean {
    return this.setWord(index, VIEW_MASK_WORD, mask);
  }

  /** The views whose shadow cascades alone draw it; true when it changed. */
  setCasterMask(index: number, mask: number): boolean {
    return this.setWord(index, CASTER_MASK_WORD, mask);
  }

  /**
   * The record's batch and its bounding radius (the radius carries a
   * custom vertex stage's displacement, so it moves with the batch's
   * shader). The batch is also the record's slot in the draw arguments
   * (`DrawArguments.slotOf`).
   */
  setBatch(index: number, batch: number, radius: number): void {
    const o = index * RECORD_WORDS;
    this.table.u32[o + BATCH_WORD] = batch;
    this.table.f32[o + RADIUS_WORD] = radius;
    this.table.mark(index);
  }

  /**
   * The record's bounding radius alone (model units): its placement's
   * largest displacement follows the placement (`World.setPlacement`).
   */
  setRadius(index: number, radius: number): void {
    this.table.f32[index * RECORD_WORDS + RADIUS_WORD] = radius;
    this.table.mark(index);
  }

  /**
   * The record's bounding sphere's center and radius (model units): a
   * placement moves it by the displacement at the center
   * (`World.setPlacement`), which the cull kernel then tests.
   */
  setBounds(index: number, center: ArrayLike<number>, radius: number): void {
    const o = index * RECORD_WORDS;
    this.table.f32[o + CENTER_WORD] = center[0]!;
    this.table.f32[o + CENTER_WORD + 1] = center[1]!;
    this.table.f32[o + CENTER_WORD + 2] = center[2]!;
    this.table.f32[o + RADIUS_WORD] = radius;
    this.table.mark(index);
  }

  /**
   * The record's placement: its block's row in the world's placements
   * buffer (`NO_PLACEMENT`: none); true when it changed.
   */
  setPlacement(index: number, row: number): boolean {
    return this.setWord(index, PLACEMENT_WORD, row);
  }

  /** The record's material (`World.setDrawMaterial`). */
  setMaterial(index: number, material: number): void {
    this.setWord(index, MATERIAL_INDEX_WORD, material);
  }

  /** A removed draw's record: hidden, with no instances. */
  clear(index: number): void {
    const o = index * RECORD_WORDS;
    this.table.u32[o + FLAGS_WORD] = RecordFlags.hidden;
    this.table.u32[o + INSTANCE_COUNT_WORD] = 0;
    this.table.mark(index);
  }

  /**
   * A mixed-LOD placeholder's views and clip block (`packClip`; both 0:
   * none); true when they changed.
   */
  setPlaceholder(index: number, mask: number, clip: number): boolean {
    const o = index * RECORD_WORDS;
    const u32 = this.table.u32;
    if (
      u32[o + PLACEHOLDER_MASK_WORD] === mask >>> 0 &&
      u32[o + CLIP_BLOCK_WORD] === clip >>> 0
    ) {
      return false;
    }
    u32[o + PLACEHOLDER_MASK_WORD] = mask >>> 0;
    u32[o + CLIP_BLOCK_WORD] = clip >>> 0;
    this.table.mark(index);
    return true;
  }

  /** The terrain clip regions a globe tile tests; true when they changed. */
  setTerrainClip(index: number, mask: number): boolean {
    return this.setWord(index, TERRAIN_CLIP_WORD, mask);
  }

  /**
   * A globe tile's imagery (`packImagery`, 0: none), shown unlit when
   * `unlit` and there is imagery; true when the record changed.
   */
  setImagery(index: number, packed: number, unlit: boolean): boolean {
    const o = index * RECORD_WORDS;
    const u32 = this.table.u32;
    const flags = u32[o + FLAGS_WORD]!;
    const next =
      packed !== 0 && unlit
        ? flags | RecordFlags.unlit
        : flags & ~RecordFlags.unlit;
    if (u32[o + IMAGERY_SLICE_WORD] === packed >>> 0 && flags === next) {
      return false;
    }
    u32[o + IMAGERY_SLICE_WORD] = packed >>> 0;
    u32[o + FLAGS_WORD] = next;
    this.table.mark(index);
    return true;
  }

  /**
   * A globe tile's imagery cross-fade: from `from` (`packImagery`) to what
   * `setImagery` set, from `seconds` on the views' clock (`View.time`); 0
   * seconds ends it. True when the record changed.
   */
  setImageryFade(index: number, from: number, seconds: number): boolean {
    const o = index * RECORD_WORDS;
    const u32 = this.table.u32;
    const f32 = this.table.f32;
    const start = seconds > 0 ? seconds : 0;
    const fromWord = start > 0 ? from >>> 0 : 0;
    if (
      u32[o + IMAGERY_FROM_WORD] === fromWord &&
      f32[o + IMAGERY_FADE_WORD] === Math.fround(start)
    ) {
      return false;
    }
    u32[o + IMAGERY_FROM_WORD] = fromWord;
    f32[o + IMAGERY_FADE_WORD] = start;
    this.table.mark(index);
    return true;
  }

  /**
   * The views' clock moved forward by `seconds` (`TransitionClock.rebase`):
   * every record's transition start and imagery fade start moves back by the
   * same, keeping its sign (0 stays 0), so the shaders keep working with small
   * times. Returns the rows that changed. A word older than the shift (one
   * that should have ended) keeps its sign and goes to a hair from 0, still
   * long done.
   */
  rebaseClock(seconds: number): number[] {
    const rows: number[] = [];
    const f32 = this.table.f32;
    const last = this.table.rows * RECORD_WORDS;
    for (let o = 0; o < last; o += RECORD_WORDS) {
      // Both words, whatever the first says: a tile can be geomorphing while
      // its imagery fades.
      const transition = this.rebaseWord(f32, o + TRANSITION_WORD, seconds);
      const fade = this.rebaseWord(f32, o + IMAGERY_FADE_WORD, seconds);
      if (transition || fade) {
        this.table.mark(o / RECORD_WORDS);
        rows.push(o / RECORD_WORDS);
      }
    }
    return rows;
  }

  private rebaseWord(f32: Float32Array, at: number, seconds: number): boolean {
    const word = f32[at]!;
    if (word === 0) {
      return false;
    }
    f32[at] = rebasedStart(word, seconds);
    return true;
  }

  /** A globe tile's night lights (`packImagery`, 0: none); true when changed. */
  setLights(index: number, packed: number): boolean {
    return this.setWord(index, LIGHTS_SLICE_WORD, packed);
  }

  /**
   * A record that draws what another does, in other views and by another
   * route (`World.twinDraw`, per-view variants): every word follows the
   * source's but the `owned` ones, and of the flags the bits in `keepFlags`.
   * True when the record changed.
   */
  mirror(
    index: number,
    source: number,
    owned: ReadonlySet<number>,
    keepFlags: number,
  ): boolean {
    const u32 = this.table.u32;
    const to = index * RECORD_WORDS;
    const from = source * RECORD_WORDS;
    let changed = false;
    for (let w = 0; w < RECORD_WORDS; w++) {
      if (owned.has(w)) {
        continue;
      }
      const value =
        w === FLAGS_WORD
          ? ((u32[from + w]! & ~keepFlags) | (u32[to + w]! & keepFlags)) >>> 0
          : u32[from + w]!;
      if (u32[to + w] !== value) {
        u32[to + w] = value;
        changed = true;
      }
    }
    if (changed) {
      this.table.mark(index);
    }
    return changed;
  }

  private setWord(index: number, word: number, value: number): boolean {
    const at = index * RECORD_WORDS + word;
    if (this.table.u32[at] === value >>> 0) {
      return false;
    }
    this.table.u32[at] = value >>> 0;
    this.table.mark(index);
    return true;
  }
}
