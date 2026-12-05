// 2.0's @cesium/time against cesium-runtime's time vector record (CS-1927;
// the owner's answer to CS-1924: the reference-frame graph moves into the
// runtime, and @cesium/time's conversions stay in TypeScript, checked against
// the runtime by this record, until the module is loaded where they run).
//
// The runtime's frames crate writes `cesium-runtime/crates/frames/vectors/
// time.txt`: its built-in leap-second table, then inputs and its outputs for
// each time function. This test reads the record as test data (no Rust is
// needed to run it) and checks two things:
//
// - The leap-second table has one copy, the crate's (`src/leap_seconds.rs`,
//   `BUILT_IN` and `BUILT_IN_EXPIRES`): @cesium/time's built-in table
//   (`leapTable.ts`) and its expiry must equal it step for step. A new leap
//   second or a new expiry goes into the crate first, then here.
// - @cesium/time's conversions (`Instant`, `LeapSeconds`, `tdbMinusTt`) give
//   the record's outputs at its inputs, and a difference fails naming the
//   function and the input:
//   - Bit for bit where both sides use only + - * /, floor and comparisons in
//     the same order (the crate is a port, operation for operation): UTC to
//     TT and back, TAI, the two-part Julian date, both TAI − UTC lookups.
//   - Within a stated bound where a sine or a logarithm is used: the runtime
//     takes them from pxfm, 2.0 from JavaScript's `Math`, whose results the
//     language leaves to each engine. TDB − TT within the larger of 2⁻⁵⁸ s
//     and 4 units in the last place (fitted: eight times the largest
//     difference measured on Node 24 (V8) on 2026-12-05, 2 units in the last
//     place or 4.3 × 10⁻¹⁹ s, at 5 of 212 vectors). TDB from TT within one
//     unit in the last place beyond that (derived: a difference in TDB − TT
//     can move the sum's rounding by one), and TT from TDB within four
//     (derived: its search steps up to four units each way); both agreed bit
//     for bit at every vector when measured. The trig is V8's own software,
//     so the result doesn't vary run to run, but a Node or V8 upgrade that
//     changes its trig could fail this test deterministically.
//
// The record is a sample: agreement here is agreement at these inputs, not a
// property of every input. Neither side's accuracy is stated by this test;
// `test/erfa.test.ts` checks TDB − TT against pyerfa.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { tdbMinusTt } from "../packages/time/src/erfa/dtdb.ts";
import { Instant } from "../packages/time/src/Instant.ts";
import { LeapSeconds } from "../packages/time/src/leapSeconds.ts";
import { LEAP_TABLE } from "../packages/time/src/leapTable.ts";

const RECORD = resolve(
  import.meta.dirname,
  "..",
  "cesium-runtime/crates/frames/vectors/time.txt",
);

const view = new DataView(new ArrayBuffer(8));

function fromHex(hex: string): number {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

function toHex(x: number): string {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** The gap from |x| to the next binary64 up: one unit in the last place. */
function ulp(x: number): number {
  view.setFloat64(0, Math.abs(x));
  const bits = view.getBigUint64(0);
  view.setBigUint64(0, bits + 1n);
  return view.getFloat64(0) - Math.abs(x);
}

/** How one output is compared: `undefined` means bit for bit. */
type Bound = (want: number) => number;

/** TDB − TT: fitted, see the header. */
const TDB_MINUS_TT: Bound = (want) => Math.max(2 ** -58, 4 * ulp(want));
/** TDB from TT: TDB − TT's bound and one unit in the last place. */
const TDB: Bound = (want) => 2 ** -58 + ulp(want);
/** TT from TDB: four units in the last place. */
const TT_FROM_TDB: Bound = (want) => 4 * ulp(want);

const leap = LeapSeconds.builtIn();

interface Check {
  readonly inputs: number;
  /** Each output's bound, or `undefined` for bit for bit. */
  readonly bounds: readonly (Bound | undefined)[];
  readonly run: (input: readonly number[]) => readonly number[];
}

const CHECKS: Readonly<Record<string, Check>> = {
  tai_minus_utc: {
    inputs: 1,
    bounds: [undefined],
    run: ([utc]) => [leap.taiMinusUtc(utc!)],
  },
  tai_minus_utc_at_tai: {
    inputs: 1,
    bounds: [undefined],
    run: ([tai]) => [leap.taiMinusUtcAtTai(tai!)],
  },
  tt_from_utc: {
    inputs: 1,
    bounds: [undefined],
    run: ([utc]) => [Instant.fromUtc(utc!, leap).tt],
  },
  utc_from_tt: {
    inputs: 1,
    bounds: [undefined],
    run: ([tt]) => [Instant.fromTt(tt!).toUtc(leap)],
  },
  tai_from_tt: {
    inputs: 1,
    bounds: [undefined],
    run: ([tt]) => [Instant.fromTt(tt!).tai()],
  },
  tt_from_tai: {
    // 2.0 has no function of its own for it: `Instant.fromIso` adds TT − TAI
    // inline to the seconds it reads in TAI. TAI 0 read that way gives 2.0's
    // TT − TAI, and this is the same sum at any TAI.
    inputs: 1,
    bounds: [undefined],
    run: ([tai]) => [
      tai! + Instant.fromIso("2000-01-01T12:00:00", "TAI", leap).tt,
    ],
  },
  jd_tt: {
    inputs: 1,
    bounds: [undefined, undefined],
    run: ([tt]) => Instant.fromTt(tt!).jdTt(),
  },
  tdb_minus_tt: {
    inputs: 2,
    bounds: [TDB_MINUS_TT],
    run: ([jd1, jd2]) => [tdbMinusTt(jd1!, jd2!)],
  },
  tdb_from_tt: {
    inputs: 1,
    bounds: [TDB],
    run: ([tt]) => [Instant.fromTt(tt!).tdb()],
  },
  tt_from_tdb: {
    inputs: 1,
    bounds: [TT_FROM_TDB],
    run: ([et]) => [Instant.fromTdb(et!).tt],
  },
};

interface Vector {
  readonly line: number;
  readonly name: string;
  readonly input: readonly number[];
  readonly outputs: readonly number[];
}

interface Record_ {
  readonly steps: readonly (readonly [number, number])[];
  readonly expires: number | undefined;
  readonly vectors: readonly Vector[];
}

function readRecord(text: string): Record_ {
  const steps: [number, number][] = [];
  let expires: number | undefined;
  const vectors: Vector[] = [];
  text.split("\n").forEach((raw, i) => {
    if (raw === "" || raw.startsWith("#")) {
      return;
    }
    const [name, ...rest] = raw.split(" ");
    const values = rest.map(fromHex);
    if (name === "leap_step") {
      steps.push([values[0]!, values[1]!]);
    } else if (name === "leap_expires") {
      expires = values[0];
    } else {
      const inputs = CHECKS[name!]?.inputs ?? 1;
      vectors.push({
        line: i + 1,
        name: name!,
        input: values.slice(0, inputs),
        outputs: values.slice(inputs),
      });
    }
  });
  return { steps, expires, vectors };
}

const same = (a: number, b: number) =>
  Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b));

/** Why 2.0's answer for `v` isn't the record's, or `undefined` when it agrees. */
function disagreement(v: Vector): string | undefined {
  const where = `${v.name} at (${v.input.join(", ")}) [${v.input.map(toHex).join(" ")}], record line ${v.line}`;
  const check = CHECKS[v.name];
  if (check === undefined) {
    return `${where}: this test doesn't know the function`;
  }
  const got = check.run(v.input);
  if (got.length !== v.outputs.length) {
    return `${where}: 2.0 gives ${got.length} values, the runtime ${v.outputs.length}`;
  }
  for (let i = 0; i < got.length; i++) {
    const want = v.outputs[i]!;
    const have = got[i]!;
    if (same(have, want)) {
      continue;
    }
    const limit = check.bounds[i]?.(want);
    if (limit === undefined || !(Math.abs(have - want) <= limit)) {
      return `${where}: output ${i} is ${have} [${toHex(have)}] in 2.0, ${want} [${toHex(want)}] in the runtime, ${
        limit === undefined
          ? "which must agree bit for bit"
          : `a difference of ${Math.abs(have - want)} against a bound of ${limit}`
      }`;
    }
  }
  return undefined;
}

describe("2.0's @cesium/time agrees with cesium-runtime's time record", () => {
  const record = readRecord(readFileSync(RECORD, "utf8"));

  it("has one leap-second table: 2.0's built-in one is the crate's, step for step", () => {
    const why =
      "the one copy is cesium-runtime/crates/frames/src/leap_seconds.rs: change it there first, rewrite the record, then follow in packages/time";
    expect(record.steps.length).toBeGreaterThan(0);
    expect(
      LEAP_TABLE.map(([s, o]) => [s, o]),
      why,
    ).toEqual(record.steps);
    expect(leap.expires, why).toBe(record.expires);
  });

  it("holds every function this test checks, with enough vectors for each", () => {
    for (const name of Object.keys(CHECKS)) {
      expect(
        record.vectors.filter((v) => v.name === name).length,
        name,
      ).toBeGreaterThanOrEqual(150);
    }
    expect(record.vectors.filter((v) => !(v.name in CHECKS))).toEqual([]);
  });

  it("agrees at every vector, bit for bit or within its stated bound", () => {
    const problems = record.vectors
      .map(disagreement)
      .filter((p): p is string => p !== undefined);
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it("names the function and input when 2.0's answer moves", () => {
    const v = record.vectors.find(
      (x) => x.name === "tt_from_utc" && Number.isFinite(x.outputs[0]),
    )!;
    const moved: Vector = {
      ...v,
      outputs: [v.outputs[0]! + ulp(v.outputs[0]!)],
    };
    expect(disagreement(moved)).toMatch(
      /^tt_from_utc at \(.*\) \[[0-9a-f ]+\], record line \d+: output 0 is .* which must agree bit for bit$/,
    );
  });
});
