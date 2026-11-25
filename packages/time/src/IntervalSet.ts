import type { Instant } from "./Instant.ts";
import {
  compareCuts,
  intervalFromCuts,
  type Cut,
  type Interval,
} from "./Interval.ts";

/** Options shared by the operations that build a set. */
export interface IntervalSetOptions<T> {
  /**
   * Whether two data values are the same. Touching or split pieces with the
   * same data become one interval. Default `Object.is`.
   */
  equals?: (a: T, b: T) => boolean;
}

/** Options for `IntervalSet.of` and `IntervalSet.union`. */
export interface IntervalMergeOptions<T> extends IntervalSetOptions<T> {
  /**
   * The data of a span that several inputs cover, folded over them in input
   * order: `merge(earlier, later)`. Default: the later one wins.
   */
  merge?: (earlier: T, later: T) => T;
}

/** Options for `IntervalSet.intersection`. */
export interface IntervalIntersectionOptions<T> extends IntervalSetOptions<T> {
  /** The data of a shared span, from this set's and the other's. Default: this set's. */
  combine?: (own: T, other: T) => T;
}

interface Piece<T> {
  start: Cut;
  stop: Cut;
  data: T;
}

/**
 * Appends a piece to a list, joining it to the last one when they touch with
 * no gap and carry the same data.
 */
function append<T>(
  out: Piece<T>[],
  piece: Piece<T>,
  equals: (a: T, b: T) => boolean,
): void {
  const last = out[out.length - 1];
  if (
    last !== undefined &&
    compareCuts(last.stop, piece.start) === 0 &&
    equals(last.data, piece.data)
  ) {
    last.stop = piece.stop;
    return;
  }
  out.push(piece);
}

/**
 * Makes a set from intervals already sorted, disjoint and non-empty. Set by
 * the class below, so the constructor stays private and no caller can break
 * the invariant.
 */
let wrap: <T>(intervals: readonly Interval<T>[]) => IntervalSet<T>;

function build<T>(pieces: Piece<T>[]): IntervalSet<T> {
  return wrap(pieces.map((p) => intervalFromCuts(p.start, p.stop, p.data)));
}

/**
 * Sorted, non-overlapping, non-empty intervals on `Instant`, each carrying
 * data. Ends may be open or closed. Immutable.
 *
 * Every operation compares the stored TT values and the end kinds, and
 * nothing else, so the result is exact in `Instant`'s representation: no
 * conversion to another time scale or to floating-point seconds. Build the
 * ends in the scale you have (`Instant.fromUtc`, `fromIso`, `fromTdb`) and
 * they land on TT as `Instant` does. Two ends are the same only when their TT
 * values are bitwise equal.
 */
export class IntervalSet<T = undefined> implements Iterable<Interval<T>> {
  /** The intervals in time order, with no overlap. */
  readonly intervals: readonly Interval<T>[];

  private constructor(intervals: readonly Interval<T>[]) {
    this.intervals = intervals;
  }

  /** The set with no instants. */
  static empty<T = undefined>(): IntervalSet<T> {
    return new IntervalSet<T>([]);
  }

  static {
    wrap = (intervals) => new IntervalSet(intervals);
  }

  /**
   * A set from any intervals, in any order, overlapping or not. Empty
   * intervals are dropped. Where intervals overlap, the data is
   * `merge(earlier, later)` folded in input order, the later winning when no
   * `merge` is given. Pieces that touch with equal data join.
   */
  static of<T = undefined>(
    intervals: Iterable<Interval<T>>,
    options: IntervalMergeOptions<T> = {},
  ): IntervalSet<T> {
    const merge = options.merge ?? ((_: T, later: T) => later);
    const equals = options.equals ?? Object.is;
    const input = [...intervals].filter((i) => !i.isEmpty);
    const starts = input
      .map((interval, index) => ({ interval, index, cut: interval.startCut() }))
      .sort((a, b) => compareCuts(a.cut, b.cut) || a.index - b.index);
    const all: Cut[] = [];
    for (const interval of input) {
      all.push(interval.startCut(), interval.stopCut());
    }
    all.sort(compareCuts);
    const bounds = all.filter(
      (cut, k) => k === 0 || compareCuts(all[k - 1]!, cut) !== 0,
    );

    // Between two neighboring cuts the covering intervals do not change.
    const out: Piece<T>[] = [];
    let active: { interval: Interval<T>; index: number }[] = [];
    let next = 0;
    for (let b = 0; b < bounds.length - 1; b++) {
      const here = bounds[b]!;
      active = active.filter(
        (a) => compareCuts(a.interval.stopCut(), here) > 0,
      );
      while (
        next < starts.length &&
        compareCuts(starts[next]!.cut, here) <= 0
      ) {
        const s = starts[next++]!;
        active.push({ interval: s.interval, index: s.index });
      }
      if (active.length === 0) {
        continue;
      }
      active.sort((x, y) => x.index - y.index);
      let data = active[0]!.interval.data;
      for (let k = 1; k < active.length; k++) {
        data = merge(data, active[k]!.interval.data);
      }
      append(out, { start: here, stop: bounds[b + 1]!, data }, equals);
    }
    return build(out);
  }

  /** The number of intervals. */
  get length(): number {
    return this.intervals.length;
  }

  /** True when the set holds no instant. */
  get isEmpty(): boolean {
    return this.intervals.length === 0;
  }

  [Symbol.iterator](): Iterator<Interval<T>> {
    return this.intervals[Symbol.iterator]();
  }

  /**
   * The interval that holds `instant`, or `undefined`. A binary search on the
   * interval starts, then an exact check of both ends.
   */
  find(instant: Instant): Interval<T> | undefined {
    const tt = instant.tt;
    if (Number.isNaN(tt)) {
      return undefined;
    }
    let lo = 0;
    let hi = this.intervals.length;
    // The first interval that starts after the instant.
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const s = this.intervals[mid]!;
      const startsAtOrBefore =
        s.start.tt < tt || (s.start.tt === tt && s.startClosed);
      if (startsAtOrBefore) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const candidate = this.intervals[lo - 1];
    return candidate !== undefined && candidate.contains(instant)
      ? candidate
      : undefined;
  }

  /** True when some interval holds `instant`. */
  contains(instant: Instant): boolean {
    return this.find(instant) !== undefined;
  }

  /** The data of the interval that holds `instant`, or `undefined`. */
  valueAt(instant: Instant): T | undefined {
    return this.find(instant)?.data;
  }

  /**
   * Every instant in this set or the other. Where both hold an instant, the
   * data is `merge(own, other)`, the other's winning when no `merge` is given.
   */
  union(
    other: IntervalSet<T>,
    options: IntervalMergeOptions<T> = {},
  ): IntervalSet<T> {
    return IntervalSet.of([...this.intervals, ...other.intervals], options);
  }

  /**
   * Every instant in both sets. A shared span carries
   * `combine(own, other)`, this set's data when no `combine` is given.
   */
  intersection(
    other: IntervalSet<T>,
    options: IntervalIntersectionOptions<T> = {},
  ): IntervalSet<T> {
    const combine = options.combine ?? ((own: T) => own);
    const equals = options.equals ?? Object.is;
    const out: Piece<T>[] = [];
    let i = 0;
    let j = 0;
    while (i < this.intervals.length && j < other.intervals.length) {
      const a = this.intervals[i]!;
      const b = other.intervals[j]!;
      const aStart = a.startCut();
      const bStart = b.startCut();
      const aStop = a.stopCut();
      const bStop = b.stopCut();
      const start = compareCuts(aStart, bStart) >= 0 ? aStart : bStart;
      const stop = compareCuts(aStop, bStop) <= 0 ? aStop : bStop;
      if (compareCuts(start, stop) < 0) {
        append(out, { start, stop, data: combine(a.data, b.data) }, equals);
      }
      if (compareCuts(aStop, bStop) <= 0) {
        i++;
      } else {
        j++;
      }
    }
    return build(out);
  }
}
