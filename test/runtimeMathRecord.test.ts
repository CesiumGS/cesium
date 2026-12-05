// 2.0's TypeScript math against cesium-runtime's geodetic vector record
// (CS-1825; the owner's answer to CS-1821: one math crate in the runtime,
// each viewer's own per-call math checked against it).
//
// The runtime's math crate writes `cesium-runtime/crates/math/vectors/
// geodetic.txt`: inputs and its outputs for each function, on WGS84, the
// Moon's sphere and a triaxial test body. This test reads the record as test
// data (no Rust is needed to run it) and runs the same inputs through
// `packages/core/src/math/ellipsoid.ts` and `transforms.ts`. A difference
// fails naming the function, the ellipsoid and the input.
//
// What is compared, and how closely:
// - Bit for bit, where both sides use only + - * / and sqrt, in the same
//   order (the crate is a port, operation for operation): the foot of a
//   point, the normal through an Earth-fixed point, the east-north-up matrix,
//   the height from an Earth-fixed point, and where each refuses the center.
// - Within a stated bound, where a sine, cosine, arctangent or arcsine is
//   used: the runtime takes them from pxfm, 2.0 from JavaScript's `Math`,
//   whose results the language leaves to each engine. Two bounds are derived
//   and one is fitted (noted beside each): the angle's 2 ulp and the
//   position's are derived (each side within 1 ulp of exact at the same
//   inputs); the normal's 2^-51 is fitted, about four times the largest
//   difference measured on Node 24 (V8) on 2026-12-04. The trig is V8's own
//   software, so the result doesn't vary run to run, but a Node or V8
//   upgrade that changes its trig could fail this test deterministically.
//
// The record is a sample, 1,812 vectors: agreement here is agreement at these
// inputs, not a property of every input. Neither side's accuracy is stated by
// this test; it states only how closely the two agree.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cartographic,
  Ellipsoid,
} from "../packages/core/src/math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../packages/core/src/math/transforms.ts";

const RECORD = resolve(
  import.meta.dirname,
  "..",
  "cesium-runtime/crates/math/vectors/geodetic.txt",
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

/** 2⁻⁵², the gap between 1 and the next binary64. */
const EPSILON = 2 ** -52;

/** How one output is compared: `undefined` means bit for bit. */
type Bound = (want: number, input: readonly number[], e: Ellipsoid) => number;

/**
 * A unit normal's component from cos and sin: within 2⁻⁵¹, an absolute bound
 * on a value of at most 1 (measured: 2⁻⁵³). Fitted, not derived: a worst case through cos·cos and the normalizing reaches about 3 to 5 × 2⁻⁵³.
 */
const NORMAL: Bound = () => 2 * EPSILON;

/**
 * A position in meters from a geodetic one: within 4 × 2⁻⁵² × (the largest
 * radius + |height|), about 5.7 nanometers on WGS84's surface (measured: 1.13
 * of that unit). Derived: each side within 1 ulp of exact at the same inputs.
 */
const POSITION: Bound = (_want, input, e) =>
  4 * EPSILON * (e.maximumRadius + Math.abs(input[2]!));

/** A longitude or latitude in radians: within 2 units in the last place (measured: 1). Derived: each side within 1 ulp of exact. */
const ANGLE: Bound = (want) => 2 * ulp(want);

interface Check {
  /** Each output's bound, or `undefined` for bit for bit. */
  readonly bounds: readonly (Bound | undefined)[];
  /** 2.0's answer for this input, or `undefined` where it refuses. */
  readonly run: (
    e: Ellipsoid,
    input: readonly number[],
  ) => readonly number[] | undefined;
}

const geodetic = (input: readonly number[]) =>
  cartographic(input[0], input[1], input[2]);

const CHECKS: Readonly<Record<string, Check>> = {
  geodetic_surface_normal_cartographic: {
    bounds: [NORMAL, NORMAL, NORMAL],
    run: (e, input) => [
      ...e.geodeticSurfaceNormalCartographic(
        geodetic(input),
        new Float64Array(3),
      ),
    ],
  },
  cartographic_to_cartesian: {
    bounds: [POSITION, POSITION, POSITION],
    run: (e, input) => [
      ...e.cartographicToCartesian(geodetic(input), new Float64Array(3)),
    ],
  },
  cartesian_to_cartographic: {
    // The height uses no transcendental, so it is bit for bit.
    bounds: [ANGLE, ANGLE, undefined],
    run: (e, input) => {
      const c = e.cartesianToCartographic(
        Float64Array.from(input),
        cartographic(),
      );
      return c && [c.longitude, c.latitude, c.height];
    },
  },
  scale_to_geodetic_surface: {
    bounds: [undefined, undefined, undefined],
    run: (e, input) => {
      const p = e.scaleToGeodeticSurface(
        Float64Array.from(input),
        new Float64Array(3),
      );
      return p && [...p];
    },
  },
  geodetic_surface_normal: {
    bounds: [undefined, undefined, undefined],
    run: (e, input) => {
      const n = e.geodeticSurfaceNormal(
        Float64Array.from(input),
        new Float64Array(3),
      );
      return n && [...n];
    },
  },
  east_north_up_to_fixed: {
    bounds: Array.from({ length: 16 }, () => undefined),
    run: (e, input) => [
      ...eastNorthUpToFixedFrame(
        Float64Array.from(input),
        e,
        new Float64Array(16),
      ),
    ],
  },
};

interface Vector {
  readonly line: number;
  readonly name: string;
  readonly radii: readonly number[];
  readonly input: readonly number[];
  /** The runtime's outputs, or its refusal's word. */
  readonly outputs: readonly number[] | string;
}

function readRecord(text: string): Vector[] {
  const out: Vector[] = [];
  text.split("\n").forEach((raw, i) => {
    if (raw === "" || raw.startsWith("#")) {
      return;
    }
    const [name, ...rest] = raw.split(" ");
    const outputs = rest.slice(6);
    out.push({
      line: i + 1,
      name: name!,
      radii: rest.slice(0, 3).map(fromHex),
      input: rest.slice(3, 6).map(fromHex),
      outputs:
        outputs.length === 1 && !/^[0-9a-f]{16}$/.test(outputs[0]!)
          ? outputs[0]!
          : outputs.map(fromHex),
    });
  });
  return out;
}

const same = (a: number, b: number) =>
  Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b));

/** Why 2.0's answer for `v` isn't the record's, or `undefined` when it agrees. */
function disagreement(v: Vector): string | undefined {
  const where = `${v.name} on radii (${v.radii.join(", ")}) m at (${v.input.join(", ")}) [${v.input.map(toHex).join(" ")}], record line ${v.line}`;
  const check = CHECKS[v.name];
  if (check === undefined) {
    return `${where}: this test doesn't know the function`;
  }
  const e = new Ellipsoid(v.radii[0]!, v.radii[1]!, v.radii[2]!);
  const got = check.run(e, v.input);
  if (typeof v.outputs === "string") {
    return got === undefined
      ? undefined
      : `${where}: the runtime refuses (${v.outputs}), 2.0 gives (${got.join(", ")})`;
  }
  if (got === undefined) {
    return `${where}: 2.0 refuses, the runtime gives (${v.outputs.join(", ")})`;
  }
  if (got.length !== v.outputs.length) {
    return `${where}: 2.0 gives ${got.length} values, the runtime ${v.outputs.length}`;
  }
  for (let i = 0; i < got.length; i++) {
    const want = v.outputs[i]!;
    const have = got[i]!;
    if (same(have, want)) {
      continue;
    }
    const bound = check.bounds[i];
    const limit = bound?.(want, v.input, e);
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

describe("2.0's TypeScript math agrees with cesium-runtime's geodetic record", () => {
  const vectors = readRecord(readFileSync(RECORD, "utf8"));

  it("holds every function this test checks, with enough vectors for each", () => {
    for (const name of Object.keys(CHECKS)) {
      expect(
        vectors.filter((v) => v.name === name).length,
        name,
      ).toBeGreaterThanOrEqual(250);
    }
    expect(vectors.filter((v) => !(v.name in CHECKS))).toEqual([]);
  });

  it("agrees at every vector, bit for bit or within its stated bound", () => {
    const problems = vectors
      .map(disagreement)
      .filter((p): p is string => p !== undefined);
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it("names the function and input when 2.0's answer moves", () => {
    const v = vectors.find(
      (x) => x.name === "cartesian_to_cartographic" && Array.isArray(x.outputs),
    )!;
    const moved: Vector = {
      ...v,
      outputs: (v.outputs as number[]).map((x, i) =>
        i === 2 ? x + ulp(x) : x,
      ),
    };
    expect(disagreement(moved)).toMatch(
      /^cartesian_to_cartographic on radii \(.*\) m at \(.*\) \[[0-9a-f ]+\], record line \d+: output 2 is .* which must agree bit for bit$/,
    );
  });
});
