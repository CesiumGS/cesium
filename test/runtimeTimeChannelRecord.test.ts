// cesium-runtime's time side channel record (CS-1804), checked two ways.
//
// The runtime's time side channel crate writes `cesium-runtime/crates/
// time-channel/vectors/time-channel.txt`: cases of samples and of
// intervals, the times asked, and what its evaluator answered, through the
// whole path (built, packed, read back, evaluated). This test reads the
// record as test data (no Rust is needed) and checks:
//
// - **Intervals against 2.0's own evaluator for them**, @cesium/time's
//   `IntervalSet` (CS-649): availability by `contains`, and values over
//   intervals by `valueAt`, bit for bit. Both compare the same binary64 TT
//   values and the same open and closed ends, so they must agree exactly.
// - **Samples against CesiumJS 1.x's `SampledProperty`**, CZML's reference
//   implementation, from the pinned 1.147 (the `cesium-engine-oracle` and
//   `cesium-oracle` aliases). 2.0 has no evaluator of CZML's samples yet
//   (the interpolation module, CS-650, will be checked against this record
//   too), so 1.x is the oracle that says the runtime evaluates "as CZML
//   specifies": the same status (a value or none) at every time, and the
//   same value bit for bit where both use only + - * / and sqrt (LINEAR,
//   LAGRANGE, HERMITE on plain components). A unit quaternion's
//   interpolation takes an arccosine, a sine and a cosine, which the runtime
//   takes from its math crate and 1.x from JavaScript's `Math`: within 2⁻⁵⁰
//   per component (fitted: about 50 times the largest difference measured,
//   1.7 × 10⁻¹⁷, at 3 of 476 components, on Node 24 on 2026-12-05). Three cases are named in the record as differing from
//   1.x, where 1.x has a bug the runtime doesn't copy; the test checks that
//   1.x still differs there, so a 1.x fix shows up: Hermite without
//   derivatives dropping terms when one component is flat, forward HOLD
//   with derivatives reading the wrong sample, and Hermite with derivatives
//   giving 0 for a stationary value with zero velocity.
//
// Every time in the record is 830,000,000 s TT plus a multiple of 2⁻¹⁰ s,
// exact as one binary64 and as 1.x's two-part `JulianDate`, so the time
// differences both sides interpolate over are the same numbers. Times 1.x
// can't hold (NaN, the infinities) are checked only against the record's
// own statuses. The record is a sample: agreement here is agreement at
// these inputs, not a property of every input. Neither side's accuracy is
// stated by this test.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import Cartesian2 from "cesium-oracle/Cartesian2.js";
import Cartesian3 from "cesium-oracle/Cartesian3.js";
import Cartesian4 from "cesium-oracle/Cartesian4.js";
import ExtrapolationType from "cesium-oracle/ExtrapolationType.js";
import HermitePolynomialApproximation from "cesium-oracle/HermitePolynomialApproximation.js";
import JulianDate from "cesium-oracle/JulianDate.js";
import LagrangePolynomialApproximation from "cesium-oracle/LagrangePolynomialApproximation.js";
import LinearApproximation from "cesium-oracle/LinearApproximation.js";
import Quaternion from "cesium-oracle/Quaternion.js";
import TimeStandard from "cesium-oracle/TimeStandard.js";
import SampledProperty from "cesium-engine-oracle/DataSources/SampledProperty.js";
import { Instant } from "../packages/time/src/Instant.ts";
import { Interval } from "../packages/time/src/Interval.ts";
import { IntervalSet } from "../packages/time/src/IntervalSet.ts";

const RECORD = resolve(
  import.meta.dirname,
  "..",
  "cesium-runtime/crates/time-channel/vectors/time-channel.txt",
);

/** The record's times are this plus a multiple of 2⁻¹⁰ s (TT, past J2000). */
const T0 = 830_000_000;
/** The quaternion's bound per component: fitted, see the header. */
const QUATERNION_BOUND = 2 ** -50;

const view = new DataView(new ArrayBuffer(8));

function fromHex(hex: string): number {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

function toHex(x: number): string {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

interface At {
  readonly t: number;
  readonly status: string;
  readonly values: number[];
}

interface SampledCase {
  readonly name: string;
  readonly kind: "plain" | "quaternion";
  readonly components: number;
  readonly derivatives: number;
  readonly algorithm: string;
  readonly degree: number;
  readonly backward: string;
  readonly backwardDuration: number;
  readonly forward: string;
  readonly forwardDuration: number;
  readonly differs: string | undefined;
  readonly samples: { t: number; values: number[] }[];
  readonly at: At[];
}

interface IntervalCase {
  readonly name: string;
  readonly intervals: Interval<number>[];
  readonly contains: { t: number; inside: boolean }[];
  readonly at: At[];
}

function parse(text: string) {
  const sampled: SampledCase[] = [];
  const intervals: IntervalCase[] = [];
  const segments: IntervalCase[] = [];
  let current: SampledCase | IntervalCase | undefined;
  const interval = (w: string[], data: number) =>
    Interval.of(
      Instant.fromTt(fromHex(w[1]!)),
      Instant.fromTt(fromHex(w[2]!)),
      {
        startClosed: w[3] === "1",
        stopClosed: w[4] === "1",
        data,
      },
    );
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const w = line.split(" ");
    switch (w[0]) {
      case "sampled": {
        const c: SampledCase = {
          name: w[1]!,
          kind: w[2] as "plain" | "quaternion",
          components: Number(w[3]),
          derivatives: Number(w[4]),
          algorithm: w[5]!,
          degree: Number(w[6]),
          backward: w[7]!,
          backwardDuration: fromHex(w[8]!),
          forward: w[9]!,
          forwardDuration: fromHex(w[10]!),
          differs: w[11] === "differs-from-1x" ? w[12] : undefined,
          samples: [],
          at: [],
        };
        sampled.push(c);
        current = c;
        break;
      }
      case "sample":
        (current as SampledCase).samples.push({
          t: fromHex(w[1]!),
          values: w.slice(2).map(fromHex),
        });
        break;
      case "at":
        current!.at.push({
          t: fromHex(w[1]!),
          status: w[2]!,
          values: w.slice(3).map(fromHex),
        });
        break;
      case "intervals":
      case "segments": {
        const c: IntervalCase = {
          name: w[1]!,
          intervals: [],
          contains: [],
          at: [],
        };
        (w[0] === "intervals" ? intervals : segments).push(c);
        current = c;
        break;
      }
      case "interval":
        (current as IntervalCase).intervals.push(interval(w, 0));
        break;
      case "segment":
        (current as IntervalCase).intervals.push(interval(w, fromHex(w[5]!)));
        break;
      case "contains":
        (current as IntervalCase).contains.push({
          t: fromHex(w[1]!),
          inside: w[2] === "1",
        });
        break;
      default:
        throw new Error(
          `time-channel.txt: a line this test doesn't read: ${line}`,
        );
    }
  }
  return { sampled, intervals, segments };
}

const record = parse(readFileSync(RECORD, "utf8"));

/** A record time as 1.x's JulianDate, exactly: TAI day and seconds. */
function julian(t: number): unknown {
  const seconds = t - T0;
  if (!Number.isInteger(seconds * 1024)) {
    throw new Error(`time-channel.txt: ${t} is off the 2⁻¹⁰ s grid`);
  }
  return new JulianDate(2461000, seconds, TimeStandard.TAI);
}

const ALGORITHMS: Record<string, unknown> = {
  linear: LinearApproximation,
  lagrange: LagrangePolynomialApproximation,
  hermite: HermitePolynomialApproximation,
};

const EXTRAPOLATION: Record<string, number> = {
  none: ExtrapolationType.NONE,
  hold: ExtrapolationType.HOLD,
  extrapolate: ExtrapolationType.EXTRAPOLATE,
};

/** 1.x's type for a case's values, and how to make one and read one. */
function typeOf(c: SampledCase) {
  if (c.kind === "quaternion") {
    return {
      type: Quaternion,
      make: (v: number[]) => new Quaternion(v[0], v[1], v[2], v[3]),
      read: (q: { x: number; y: number; z: number; w: number }) => [
        q.x,
        q.y,
        q.z,
        q.w,
      ],
    };
  }
  switch (c.components) {
    case 1:
      return {
        type: Number,
        make: (v: number[]) => v[0],
        read: (x: number) => [x],
      };
    case 2:
      return {
        type: Cartesian2,
        make: (v: number[]) => new Cartesian2(v[0], v[1]),
        read: (p: { x: number; y: number }) => [p.x, p.y],
      };
    case 3:
      return {
        type: Cartesian3,
        make: (v: number[]) => new Cartesian3(v[0], v[1], v[2]),
        read: (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z],
      };
    case 4:
      return {
        type: Cartesian4,
        make: (v: number[]) => new Cartesian4(v[0], v[1], v[2], v[3]),
        read: (p: { x: number; y: number; z: number; w: number }) => [
          p.x,
          p.y,
          p.z,
          p.w,
        ],
      };
    default:
      throw new Error(`no 1.x type for ${c.components} components`);
  }
}

/** The case as a 1.x SampledProperty, as CzmlDataSource would set it up. */
function oneX(c: SampledCase) {
  const { type, make, read } = typeOf(c);
  const derivativeTypes =
    c.derivatives > 0 ? new Array(c.derivatives).fill(type) : undefined;
  const property = new SampledProperty(type, derivativeTypes);
  property.setInterpolationOptions({
    interpolationAlgorithm: ALGORITHMS[c.algorithm],
    interpolationDegree: c.degree,
  });
  property.backwardExtrapolationType = EXTRAPOLATION[c.backward];
  property.backwardExtrapolationDuration = c.backwardDuration;
  property.forwardExtrapolationType = EXTRAPOLATION[c.forward];
  property.forwardExtrapolationDuration = c.forwardDuration;
  for (const s of c.samples) {
    const parts = [];
    for (let d = 0; d <= c.derivatives; d++) {
      parts.push(
        make(s.values.slice(d * c.components, (d + 1) * c.components)),
      );
    }
    property.addSample(
      julian(s.t),
      parts[0],
      c.derivatives > 0 ? parts.slice(1) : undefined,
    );
  }
  return (t: number): number[] | undefined => {
    const value = property.getValue(julian(t));
    return value === undefined ? undefined : read(value);
  };
}

/** Why a record line and 1.x disagree, or undefined when they agree. */
function disagreement(
  c: SampledCase,
  at: At,
  got: number[] | undefined,
): string | undefined {
  if ((at.status === "value") !== (got !== undefined)) {
    return `status ${at.status}, 1.x ${got === undefined ? "no value" : "a value"}`;
  }
  if (got === undefined) {
    return undefined;
  }
  for (let k = 0; k < c.components; k++) {
    const want = at.values[k]!;
    const ok =
      c.kind === "quaternion"
        ? Math.abs(got[k]! - want) <= QUATERNION_BOUND
        : toHex(got[k]!) === toHex(want);
    if (!ok) {
      return `component ${k}: runtime ${want} (${toHex(want)}), 1.x ${got[k]} (${toHex(got[k]!)})`;
    }
  }
  return undefined;
}

describe("the time side channel's record against CesiumJS 1.x's SampledProperty", () => {
  it("holds the sampled cases this test expects", () => {
    expect(record.sampled.map((c) => c.name)).toContain("lagrange5_orbit");
    expect(record.sampled.length).toBeGreaterThanOrEqual(16);
    // The three 1.x bugs the runtime doesn't copy, a case of each.
    expect(
      record.sampled.flatMap((c) => (c.differs ? [[c.name, c.differs]] : [])),
    ).toEqual([
      ["hermite3_flat_axis", "hermite-order-zero-drops-terms"],
      ["hold_forward_with_velocity", "forward-hold-reads-the-wrong-sample"],
      [
        "hermite_stationary_with_velocity",
        "hermite-with-derivatives-drops-a-constant",
      ],
    ]);
  });

  for (const c of record.sampled) {
    it(`${c.name}: ${c.differs ? `still differs from 1.x (${c.differs})` : "agrees with 1.x at every time"}`, () => {
      const valueAt = oneX(c);
      const problems: string[] = [];
      for (const at of c.at) {
        if (!Number.isFinite(at.t)) {
          // 1.x's JulianDate can't hold it; the runtime refuses it by name.
          expect(at.status).toBe("time-not-finite");
          continue;
        }
        const why = disagreement(c, at, valueAt(at.t));
        if (why) {
          problems.push(`at T0 + ${at.t - T0} s: ${why}`);
        }
      }
      if (c.differs) {
        // A 1.x bug the runtime doesn't copy (src/interpolate.rs and
        // src/evaluate.rs name each): 1.x must still differ somewhere, and
        // never at a sample's own time.
        expect(
          problems.length,
          `${c.name} now agrees with 1.x`,
        ).toBeGreaterThan(0);
        const sampleTimes = new Set(c.samples.map((s) => s.t));
        for (const at of c.at) {
          if (sampleTimes.has(at.t)) {
            expect(disagreement(c, at, valueAt(at.t))).toBeUndefined();
          }
        }
      } else {
        expect(problems).toEqual([]);
      }
    });
  }
});

describe("the time side channel's record against @cesium/time's IntervalSet", () => {
  it("holds availability and values over intervals", () => {
    expect(record.intervals.length).toBeGreaterThanOrEqual(4);
    expect(record.segments.length).toBeGreaterThanOrEqual(1);
  });

  for (const c of record.intervals) {
    it(`availability ${c.name}: contains agrees at every time`, () => {
      const set = IntervalSet.of(c.intervals);
      for (const { t, inside } of c.contains) {
        expect(set.contains(Instant.fromTt(t)), `at ${t}`).toBe(inside);
      }
    });
  }

  for (const c of record.segments) {
    it(`values over intervals ${c.name}: valueAt agrees at every time`, () => {
      const set = IntervalSet.of(c.intervals, { equals: () => false });
      for (const at of c.at) {
        const value = set.valueAt(Instant.fromTt(at.t));
        if (value === undefined) {
          // A NaN time is in no interval, and the runtime names it.
          expect(at.status, `at ${at.t}`).toBe(
            Number.isNaN(at.t) ? "time-not-finite" : "no-interval",
          );
        } else {
          expect(at.status, `at ${at.t}`).toBe("value");
          expect(toHex(at.values[0]!), `at ${at.t}`).toBe(toHex(value));
        }
      }
    });
  }
});
