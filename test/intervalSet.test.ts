import { describe, expect, it } from "vitest";
import { Instant } from "../packages/time/src/Instant.ts";
import { Interval } from "../packages/time/src/Interval.ts";
import { IntervalSet } from "../packages/time/src/IntervalSet.ts";
import { LeapSeconds } from "../packages/time/src/leapSeconds.ts";

const t = (tt: number) => Instant.fromTt(tt);
const span = <T>(
  a: number,
  b: number,
  data: T,
  startClosed = true,
  stopClosed = true,
) => Interval.of(t(a), t(b), { data, startClosed, stopClosed });

/** Describes a set as `[a,b)=data` strings, for compact assertions. */
function show<T>(set: IntervalSet<T>): string[] {
  return set.intervals.map(
    (i) =>
      `${i.startClosed ? "[" : "("}${i.start.tt},${i.stop.tt}${
        i.stopClosed ? "]" : ")"
      }=${String(i.data)}`,
  );
}

describe("Interval", () => {
  it("honors open and closed ends in contains", () => {
    const closed = span(1, 2, "x");
    expect(closed.contains(t(1))).toBe(true);
    expect(closed.contains(t(2))).toBe(true);
    const open = span(1, 2, "x", false, false);
    expect(open.contains(t(1))).toBe(false);
    expect(open.contains(t(2))).toBe(false);
    expect(open.contains(t(1.5))).toBe(true);
    expect(closed.contains(t(2.5))).toBe(false);
    expect(closed.contains(t(Number.NaN))).toBe(false);
  });

  it("is empty when its ends meet and either is open", () => {
    expect(span(3, 3, "x").isEmpty).toBe(false);
    expect(span(3, 3, "x", false, true).isEmpty).toBe(true);
    expect(span(3, 3, "x", true, false).isEmpty).toBe(true);
  });

  it("refuses a start after its stop and NaN", () => {
    expect(() => span(2, 1, "x")).toThrow(/start/);
    expect(() => span(Number.NaN, 1, "x")).toThrow(/NaN/);
  });

  it("holds an unbounded span", () => {
    const all = Interval.of(t(-Infinity), t(Infinity), { data: 1 });
    expect(all.contains(t(1e30))).toBe(true);
  });
});

describe("IntervalSet.of and lookup", () => {
  it("sorts its input and finds the interval at an instant", () => {
    const set = IntervalSet.of([span(4, 6, "c"), span(0, 2, "a")]);
    expect(show(set)).toEqual(["[0,2]=a", "[4,6]=c"]);
    expect(set.valueAt(t(1))).toBe("a");
    expect(set.valueAt(t(5))).toBe("c");
    expect(set.valueAt(t(3))).toBeUndefined();
    expect(set.valueAt(t(-1))).toBeUndefined();
    expect(set.valueAt(t(7))).toBeUndefined();
    expect(set.contains(t(2))).toBe(true);
  });

  it("resolves the instant shared by half-open neighbors to one side", () => {
    const set = IntervalSet.of([
      span(0, 1, "a", true, false),
      span(1, 2, "b", true, true),
    ]);
    expect(set.valueAt(t(1))).toBe("b");
    expect(set.valueAt(t(Math.fround(0.99999)))).toBe("a");
  });

  it("finds the closed stop of the interval before an open start", () => {
    const set = IntervalSet.of([span(0, 1, "a"), span(1, 2, "b", false, true)]);
    expect(set.valueAt(t(1))).toBe("a");
    expect(set.valueAt(t(1.5))).toBe("b");
  });

  it("leaves a gap at an instant that both neighbors leave open", () => {
    const set = IntervalSet.of([
      span(0, 1, "a", true, false),
      span(1, 2, "b", false, true),
    ]);
    expect(show(set)).toEqual(["[0,1)=a", "(1,2]=b"]);
    expect(set.find(t(1))).toBeUndefined();
  });

  it("joins touching intervals with equal data, not unequal", () => {
    const equal = IntervalSet.of([
      span(0, 1, "a", true, false),
      span(1, 2, "a"),
    ]);
    expect(show(equal)).toEqual(["[0,2]=a"]);
    const unequal = IntervalSet.of([
      span(0, 1, "a", true, false),
      span(1, 2, "b"),
    ]);
    expect(show(unequal)).toEqual(["[0,1)=a", "[1,2]=b"]);
  });

  it("does not join closed neighbors that overlap at an instant with unequal data", () => {
    const set = IntervalSet.of([span(0, 1, "a"), span(1, 2, "b")]);
    // The later input wins at the shared instant 1.
    expect(show(set)).toEqual(["[0,1)=a", "[1,2]=b"]);
  });

  it("lets the later input win an overlap, and splits the loser", () => {
    const set = IntervalSet.of([span(0, 10, "a"), span(3, 5, "b")]);
    expect(show(set)).toEqual(["[0,3)=a", "[3,5]=b", "(5,10]=a"]);
  });

  it("folds merge over every cover in input order", () => {
    const set = IntervalSet.of(
      [span(0, 4, "a"), span(2, 6, "b"), span(3, 5, "c")],
      { merge: (x, y) => x + y },
    );
    expect(show(set)).toEqual([
      "[0,2)=a",
      "[2,3)=ab",
      "[3,4]=abc",
      "(4,5]=bc",
      "(5,6]=b",
    ]);
  });

  it("drops empty intervals and handles an empty input", () => {
    expect(IntervalSet.of([span(1, 1, "x", false, true)]).isEmpty).toBe(true);
    expect(IntervalSet.empty().find(t(0))).toBeUndefined();
    expect(IntervalSet.of([span(1, 1, "x")]).valueAt(t(1))).toBe("x");
  });

  it("uses a given equals", () => {
    const set = IntervalSet.of(
      [span(0, 1, { n: 1 }, true, false), span(1, 2, { n: 1 })],
      { equals: (a, b) => a.n === b.n },
    );
    expect(set.length).toBe(1);
  });

  it("finds across many intervals", () => {
    const parts = Array.from({ length: 1000 }, (_, k) =>
      span(k * 2, k * 2 + 1, k),
    );
    const set = IntervalSet.of(parts);
    for (const k of [0, 1, 499, 998, 999]) {
      expect(set.valueAt(t(k * 2 + 0.5))).toBe(k);
      expect(set.find(t(k * 2 + 1.5))).toBeUndefined();
    }
  });
});

describe("IntervalSet.union", () => {
  it("covers both sets and prefers the other's data on overlap", () => {
    const a = IntervalSet.of([span(0, 4, "a")]);
    const b = IntervalSet.of([span(2, 6, "b"), span(8, 9, "b")]);
    expect(show(a.union(b))).toEqual(["[0,2)=a", "[2,6]=b", "[8,9]=b"]);
    expect(show(a.union(b, { merge: (x, y) => x + y }))).toEqual([
      "[0,2)=a",
      "[2,4]=ab",
      "(4,6]=b",
      "[8,9]=b",
    ]);
  });

  it("joins at a shared open and closed end when the data is equal", () => {
    const a = IntervalSet.of([span(0, 1, "a", true, false)]);
    const b = IntervalSet.of([span(1, 2, "a")]);
    expect(show(a.union(b))).toEqual(["[0,2]=a"]);
  });
});

describe("IntervalSet.intersection", () => {
  it("keeps the shared spans with this set's data", () => {
    const a = IntervalSet.of([span(0, 4, "a"), span(6, 10, "a2")]);
    const b = IntervalSet.of([span(2, 7, "b"), span(9, 12, "b2")]);
    expect(show(a.intersection(b))).toEqual([
      "[2,4]=a",
      "[6,7]=a2",
      "[9,10]=a2",
    ]);
    expect(show(a.intersection(b, { combine: (x, y) => x + y }))).toEqual([
      "[2,4]=ab",
      "[6,7]=a2b",
      "[9,10]=a2b2",
    ]);
  });

  it("honors open ends and drops a touch with no shared instant", () => {
    const a = IntervalSet.of([span(0, 2, "a", true, false)]);
    const b = IntervalSet.of([span(2, 3, "b")]);
    expect(a.intersection(b).isEmpty).toBe(true);
    const c = IntervalSet.of([span(0, 2, "a", true, true)]);
    expect(show(c.intersection(b))).toEqual(["[2,2]=a"]);
    const d = IntervalSet.of([span(0, 5, "a", false, true)]);
    const e = IntervalSet.of([span(-1, 0, "e")]);
    expect(d.intersection(e).isEmpty).toBe(true);
  });

  it("splits one interval across several of the other", () => {
    const a = IntervalSet.of([span(0, 10, "a")]);
    const b = IntervalSet.of([span(1, 2, "x"), span(3, 4, "y")]);
    expect(show(a.intersection(b, { combine: (_o, p) => p }))).toEqual([
      "[1,2]=x",
      "[3,4]=y",
    ]);
  });
});

describe("exactness in Instant's representation", () => {
  it("tells apart TT values one float64 step from each other", () => {
    const base = 7.5e8; // a TT around 2023, in seconds past J2000
    const next = base + 2 ** -22; // one ulp above `base`
    expect(next).toBeGreaterThan(base);
    const set = IntervalSet.of([
      span(base, next, "a", true, false),
      span(next, next + 1, "b"),
    ]);
    expect(set.valueAt(t(base))).toBe("a");
    expect(set.valueAt(t(next))).toBe("b");
    const gap = IntervalSet.of([span(base, base, "a"), span(next, next, "b")]);
    expect(gap.length).toBe(2);
    expect(gap.find(t(base))?.data).toBe("a");
  });

  it("places UTC-built ends across a leap second", () => {
    const leap = LeapSeconds.builtIn();
    // 2016-12-31T23:59:60 is the inserted second; UTC ms cannot name it.
    const before = Instant.fromIso("2016-12-31T23:59:59", "UTC", leap);
    const inserted = Instant.fromIso("2016-12-31T23:59:60", "UTC", leap);
    const after = Instant.fromIso("2017-01-01T00:00:00", "UTC", leap);
    expect(inserted.tt - before.tt).toBe(1);
    const set = IntervalSet.of([
      Interval.of(before, inserted, { data: "a", stopClosed: false }),
      Interval.of(inserted, after, { data: "b", stopClosed: false }),
    ]);
    expect(set.valueAt(before)).toBe("a");
    expect(set.valueAt(inserted)).toBe("b");
    // Half a second into the inserted second: a plain UTC-ms count would put
    // this in the next day's first second.
    expect(set.valueAt(t(inserted.tt + 0.5))).toBe("b");
    expect(set.valueAt(t(inserted.tt - 0.5))).toBe("a");
    expect(set.valueAt(after)).toBeUndefined();
  });

  it("agrees between scales that name the same instant", () => {
    const leap = LeapSeconds.builtIn();
    const utc = Instant.fromIso("2020-01-01T00:00:00", "UTC", leap);
    const tai = Instant.fromIso("2020-01-01T00:00:37", "TAI", leap);
    expect(utc.tt).toBe(tai.tt);
    const set = IntervalSet.of([
      Interval.of(utc, t(utc.tt + 10), { data: "x", startClosed: false }),
    ]);
    expect(set.contains(tai)).toBe(false);
  });
});
