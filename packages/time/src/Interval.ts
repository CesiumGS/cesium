import { Instant } from "./Instant.ts";

/** Options for `Interval.of`. */
export interface IntervalOptions<T> {
  /** Whether the start instant belongs to the interval. Default `true`. */
  startClosed?: boolean;
  /** Whether the stop instant belongs to the interval. Default `true`. */
  stopClosed?: boolean;
  /** The value the interval carries. */
  data?: T;
}

/**
 * A boundary of an interval, placed on the line of TT seconds: just before
 * (`side` -1) or just after (`side` +1) a TT value. A closed start and an open
 * stop sit just before their instant; an open start and a closed stop sit just
 * after it. Two intervals touch, with no gap and no overlap, exactly when one
 * stop cut equals the other's start cut, and every set operation is a
 * comparison of cuts. The comparison reads `Instant.tt` as stored, so nothing
 * passes through a conversion or a rounding.
 */
export interface Cut {
  readonly tt: number;
  readonly side: -1 | 1;
}

/** Orders cuts: by TT, then just-before ahead of just-after. */
export function compareCuts(a: Cut, b: Cut): number {
  if (a.tt !== b.tt) {
    return a.tt < b.tt ? -1 : 1;
  }
  return a.side - b.side;
}

/**
 * A span of time between two instants, each end open or closed, carrying
 * optional data. Immutable. An interval whose start is after its stop cannot
 * be made; one whose ends meet at a single instant is empty unless both ends
 * are closed.
 *
 * Both ends may be infinite (`Instant.fromTt(Infinity)`), for a span with no
 * bound on one side.
 */
export class Interval<T = undefined> {
  readonly start: Instant;
  readonly stop: Instant;
  readonly startClosed: boolean;
  readonly stopClosed: boolean;
  readonly data: T;

  // A plain field set, not parameter properties: this package is read under
  // Node's type stripping (see `Instant`).
  private constructor(
    start: Instant,
    stop: Instant,
    startClosed: boolean,
    stopClosed: boolean,
    data: T,
  ) {
    this.start = start;
    this.stop = stop;
    this.startClosed = startClosed;
    this.stopClosed = stopClosed;
    this.data = data;
  }

  /**
   * An interval from `start` to `stop`. Both ends are closed unless the
   * options say otherwise. Throws when an instant is NaN or `start` is after
   * `stop`.
   */
  static of<T = undefined>(
    start: Instant,
    stop: Instant,
    options: IntervalOptions<T> = {},
  ): Interval<T> {
    if (Number.isNaN(start.tt) || Number.isNaN(stop.tt)) {
      throw new Error("An interval's instants must not be NaN");
    }
    if (start.tt > stop.tt) {
      throw new Error("An interval's start must not be after its stop");
    }
    return new Interval<T>(
      start,
      stop,
      options.startClosed ?? true,
      options.stopClosed ?? true,
      options.data as T,
    );
  }

  /** The cut where the interval begins. */
  startCut(): Cut {
    return { tt: this.start.tt, side: this.startClosed ? -1 : 1 };
  }

  /** The cut where the interval ends. */
  stopCut(): Cut {
    return { tt: this.stop.tt, side: this.stopClosed ? 1 : -1 };
  }

  /** True when no instant belongs to the interval. */
  get isEmpty(): boolean {
    return compareCuts(this.startCut(), this.stopCut()) >= 0;
  }

  /** True when `instant` lies inside the interval, honoring open ends. */
  contains(instant: Instant): boolean {
    const tt = instant.tt;
    if (Number.isNaN(tt)) {
      return false;
    }
    const afterStart =
      tt > this.start.tt || (this.startClosed && tt === this.start.tt);
    const beforeStop =
      tt < this.stop.tt || (this.stopClosed && tt === this.stop.tt);
    return afterStart && beforeStop;
  }

  /** The interval with other data, the same span. */
  withData<U>(data: U): Interval<U> {
    return new Interval<U>(
      this.start,
      this.stop,
      this.startClosed,
      this.stopClosed,
      data,
    );
  }
}

/** An interval between two cuts, with the data given. */
export function intervalFromCuts<T>(
  start: Cut,
  stop: Cut,
  data: T,
): Interval<T> {
  return Interval.of(Instant.fromTt(start.tt), Instant.fromTt(stop.tt), {
    startClosed: start.side === -1,
    stopClosed: stop.side === 1,
    data,
  });
}
