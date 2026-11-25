// The df64 center pass (`CompiledRoute.centerConstantsWgsl`) against the
// CPU's float64 path (`CompiledRoute.centerConstants`), CS-955. A route with
// a dynamic parameter and 16 or more draws has its records remade on the GPU
// (scene/world/routes.ts), in df64: two-sum and two-product, which need the
// compiler to keep the order of float operations. Where it reassociates
// (relaxed math), each error term folds to 0 and the pass is float32, off by
// tenths of a meter at the Earth's surface (the Fable accuracy review, F1).
//
// Here are the bound a record is held to, the comparison of the GPU's
// records with the CPU's, and the fixed case the engine's self-test runs on a
// device before any routed draw reads a record the pass wrote
// (gpu/centerPassProbe.ts). This file has no `gpu/` import: it hands the GPU
// layer plain data (`centerPassRun`, `centerPassSelfTest`), which fits the
// interfaces gpu/centerPassProbe.ts defines by shape. The Lab's readback (`bench/irWgsl.ts`, its
// "center pass" rows) runs the same comparison on the built-ins.
//
// What a record holds that the bound covers: the center term with the eye at
// the origin, F(c) + Σⱼ sⱼ·Gⱼ(c) on each axis (centerTerm.ts reads F(c) and
// each Gⱼ as parts, and sⱼ is a separable parameter's value). The eye is
// exact in the center term's parts at the Earth's scale, so the record's
// error is the center term's error wherever the eye is; the center term's own
// rounding is CS-921's bound (`centerTermBound`), read back by the route
// cases. The record's other floats, the center values the residual rules
// read, are float32 on both paths; the route cases' change bound covers them.
import { fromFixParts } from "./centerTerm.ts";
import type { CompiledRoute, CompileOptions, ParamRecord } from "./compile.ts";
import { affine, curvilinear, TransformGraph } from "./graph.ts";
import { routeBetween, type Route } from "./route.ts";

/** WGS84's semi-major axis, in meters: the Earth's surface in the bound below. */
export const EARTH_SURFACE_M = 6378137;

/**
 * The df64 center pass's stated accuracy, in meters at the Earth's surface:
 * transform/df64Wgsl.ts states "a position on the Earth to 1e-7 m" (its
 * operations about 10⁻¹⁴ relative, which is 6.4 × 10⁻⁸ m at 6.4 × 10⁶ m). A
 * record the pass makes further than this from the CPU's float64 one breaks
 * that statement, and with it the route's: where the self-test's error is
 * larger, the engine makes those records on the CPU. Stated, not tuned.
 */
export const CENTER_PASS_BOUND_M = 1e-7;

/**
 * The same bound as a fraction of a record's size (`recordScale`), for a
 * route in other units or at another scale: 10⁻⁷ m over 6,378,137 m, about
 * 1.6 × 10⁻¹⁴. At the Earth's surface it is `CENTER_PASS_BOUND_M`.
 */
export const CENTER_PASS_RELATIVE = CENTER_PASS_BOUND_M / EARTH_SURFACE_M;

/** The separable parameters' values, by key, in `compiled.separableParams`' order. */
function separableValues(
  compiled: CompiledRoute,
  values: ParamRecord,
): number[] {
  return compiled.separableParams.map((key) => values[key] ?? 0);
}

/**
 * A record's center term with the eye at the origin, on axis `axis`: F(c)
 * plus each separable parameter times its derivative, from the parts at
 * float `at` of `records`, in float64.
 */
export function recordTerm(
  compiled: CompiledRoute,
  values: ParamRecord,
  records: ArrayLike<number>,
  at: number,
  axis: number,
): number {
  const { fields } = compiled.perDrawLayout;
  let t = fromFixParts(records, at + fields.out! + 4 * axis);
  separableValues(compiled, values).forEach((s, j) => {
    const key = compiled.separableParams[j]!;
    t += s * fromFixParts(records, at + fields[`outG:${key}`]! + 4 * axis);
  });
  return t;
}

/** A record's size, the bound's scale: |F(c)| plus each |sⱼ|·|Gⱼ(c)|, as vectors. */
export function recordScale(
  compiled: CompiledRoute,
  values: ParamRecord,
  records: ArrayLike<number>,
  at: number,
): number {
  const { fields } = compiled.perDrawLayout;
  const norm = (offset: number) =>
    Math.hypot(
      fromFixParts(records, at + offset),
      fromFixParts(records, at + offset + 4),
      fromFixParts(records, at + offset + 8),
    );
  let scale = norm(fields.out!);
  separableValues(compiled, values).forEach((s, j) => {
    const key = compiled.separableParams[j]!;
    scale += Math.abs(s) * norm(fields[`outG:${key}`]!);
  });
  return scale;
}

/** GPU records against CPU ones, draw by draw. */
export interface RecordComparison {
  /** Records compared. */
  readonly draws: number;
  /** Each draw's largest |GPU − CPU| center term over its three axes, in the route's output units. */
  readonly errors: Float64Array;
  /** Each draw's error over what the bound allows it (`CENTER_PASS_RELATIVE` of its size). */
  readonly ratios: Float64Array;
  /** The largest error, in the route's output units (NaN or Infinity where a record isn't finite). */
  readonly maxError: number;
  /** The largest ratio: the records are within the bound when it is at most 1. */
  readonly worstRatio: number;
}

/**
 * Compares `count` records the GPU wrote with the CPU's for the same draws:
 * draw i's record starts at float i·`perDrawLayout.floats` of each.
 */
export function compareRecords(
  compiled: CompiledRoute,
  values: ParamRecord,
  gpu: ArrayLike<number>,
  cpu: ArrayLike<number>,
  count: number,
): RecordComparison {
  const stride = compiled.perDrawLayout.floats;
  const errors = new Float64Array(count);
  const ratios = new Float64Array(count);
  let maxError = 0;
  let worstRatio = 0;
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    let error = 0;
    for (let a = 0; a < 3; a++) {
      const d = Math.abs(
        recordTerm(compiled, values, gpu, at, a) -
          recordTerm(compiled, values, cpu, at, a),
      );
      // NaN is the worst error there is.
      error = Number.isNaN(d) ? Infinity : Math.max(error, d);
    }
    const allowed =
      CENTER_PASS_RELATIVE * recordScale(compiled, values, cpu, at);
    const ratio = allowed > 0 ? error / allowed : error === 0 ? 0 : Infinity;
    errors[i] = error;
    ratios[i] = ratio;
    maxError = Math.max(maxError, error);
    worstRatio = Math.max(worstRatio, ratio);
  }
  return { draws: count, errors, ratios, maxError, worstRatio };
}

/** The CPU's float64 records for `centers`, one after another (`perDrawLayout.floats` each). */
export function cpuRecords(
  compiled: CompiledRoute,
  route: Route,
  centers: readonly ArrayLike<number>[],
  values?: ParamRecord,
): Float32Array {
  const stride = compiled.perDrawLayout.floats;
  const out = new Float32Array(Math.max(1, stride * centers.length));
  centers.forEach((c, i) => {
    compiled.centerConstants(
      c,
      values,
      route,
      out.subarray(i * stride, (i + 1) * stride),
    );
  });
  return out;
}

// --- The self-test's fixed case ---------------------------------------------

/** WGS84's first eccentricity squared. */
const WGS84_E2 = 0.0066943799901413165;
const RAD = Math.PI / 180;

/**
 * Geographic (longitude and latitude in degrees, height in meters) to
 * geocentric meters, with the ellipsoid's semi-major axis `a` and
 * eccentricity squared `e2` as parameters that aren't separable: a dynamic
 * route at the Earth's surface, with sines, cosines, a square root and a
 * division in its chain, as the built-ins' geodetic steps have.
 */
const SELF_TEST_SOURCE = `(p, params) => {
  const lam = p[0] * ${RAD};
  const phi = p[1] * ${RAD};
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const nn = params.a / Math.sqrt(1 - params.e2 * s * s);
  return [
    (nn + p[2]) * c * Math.cos(lam),
    (nn + p[2]) * c * Math.sin(lam),
    (nn * (1 - params.e2) + p[2]) * s,
  ];
}`;

/** The self-test's draw centers: 16 points over the globe at heights from 0 to 8,848 m. */
export const SELF_TEST_CENTERS: readonly (readonly [number, number, number])[] =
  Array.from({ length: 16 }, (_, k) => [
    -175 + 22.5 * k + 0.123,
    80 * Math.sin(1.7 * k + 0.3),
    [0, 12.5, 480.25, 8848][k % 4]!,
  ]);

/** What the self-test runs: the route, compiled with its center pass, its draws, and the CPU's records. */
export interface CenterPassCase {
  readonly route: Route;
  readonly compiled: CompiledRoute;
  readonly centers: readonly ArrayLike<number>[];
  readonly values: ParamRecord;
  /** The CPU's float64 records for `centers`. */
  readonly cpu: Float32Array;
}

/** The compiler, as `irPasses().compileRoute` gives it (lazyIr.ts). */
export type CompileRouteFn = (
  route: Route,
  options?: CompileOptions,
) => CompiledRoute | { readonly ok: false; readonly reason: string };

/**
 * The self-test's fixed case: `SELF_TEST_SOURCE` from content to the world,
 * compiled without normals (the records' center term is what is checked) and
 * with its center pass, at `SELF_TEST_CENTERS`.
 */
export function selfTestCase(compileRoute: CompileRouteFn): CenterPassCase {
  const graph = new TransformGraph();
  const world = graph.root("world");
  const step = graph.add(
    "step",
    world,
    curvilinear({
      id: "centerPassSelfTest",
      forward(p, params, out) {
        const lam = p[0]! * RAD;
        const phi = p[1]! * RAD;
        const s = Math.sin(phi);
        const c = Math.cos(phi);
        const nn = params.a! / Math.sqrt(1 - params.e2! * s * s);
        out[0] = (nn + p[2]!) * c * Math.cos(lam);
        out[1] = (nn + p[2]!) * c * Math.sin(lam);
        out[2] = (nn * (1 - params.e2!) + p[2]!) * s;
      },
      params: { a: EARTH_SURFACE_M, e2: WGS84_E2 },
      source: SELF_TEST_SOURCE,
    }),
  );
  const content = graph.add(
    "content",
    step,
    affine({ matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }),
  );
  const route = routeBetween(content, world);
  const compiled = compileRoute(route, { normals: false });
  if (!compiled.ok) {
    throw new Error(`the center pass's self-test: ${compiled.reason}`);
  }
  if (!compiled.centerConstantsWgsl) {
    throw new Error("the center pass's self-test: no center pass");
  }
  const values = compiled.paramValues(route);
  return {
    route,
    compiled,
    centers: SELF_TEST_CENTERS,
    values,
    cpu: cpuRecords(compiled, route, SELF_TEST_CENTERS, values),
  };
}

// --- What the GPU layer runs (plain data) ------------------------------------

/**
 * One dispatch of `compiled`'s center pass for `centers`, as plain data: the
 * shape gpu/centerPassProbe.ts's `CenterPassRun` has, which `runCenterPass`
 * runs. The route must be compiled without `centerRows`.
 */
export function centerPassRun(
  compiled: CompiledRoute,
  route: Route,
  centers: readonly ArrayLike<number>[],
  values?: ParamRecord,
): {
  readonly code: string;
  readonly uniforms: Float32Array;
  readonly centers: Float32Array;
  readonly draws: number;
  readonly recordFloats: number;
} {
  const code = compiled.centerConstantsWgsl;
  if (!code) {
    throw new Error("the route has no center pass");
  }
  return {
    code,
    uniforms: compiled.centerUniforms(route, centers.length, values),
    centers: compiled.packCenters(centers),
    draws: centers.length,
    recordFloats: compiled.perDrawLayout.floats,
  };
}

/** What judging the self-test's records found (gpu/centerPassProbe.ts's `CenterPassVerdict`, and the comparison). */
export interface SelfTestVerdict {
  readonly within: boolean;
  /** The largest error, in meters at the Earth's surface. */
  readonly maxErrorM: number;
  readonly worstRatio: number;
  readonly comparison: RecordComparison;
}

/**
 * The self-test's case as the GPU layer takes it (gpu/centerPassProbe.ts's
 * `CenterPassSelfTest`): the pass to run, and a judge that holds the records
 * it wrote against the CPU's float64 ones to `CENTER_PASS_BOUND_M`.
 */
export function centerPassSelfTest(compileRoute: CompileRouteFn): {
  readonly run: ReturnType<typeof centerPassRun>;
  judge(records: Float32Array): SelfTestVerdict;
} {
  const c = selfTestCase(compileRoute);
  return {
    run: centerPassRun(c.compiled, c.route, c.centers, c.values),
    judge(records) {
      const comparison = compareRecords(
        c.compiled,
        c.values,
        records,
        c.cpu,
        c.centers.length,
      );
      return {
        within: comparison.worstRatio <= 1,
        maxErrorM: comparison.maxError,
        worstRatio: comparison.worstRatio,
        comparison,
      };
    },
  };
}
