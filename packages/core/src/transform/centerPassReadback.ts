// CS-955's readback of the df64 center pass: for a route with 16 or more
// draws, the compiled route's center pass (`centerConstantsWgsl`) runs on the
// GPU (gpu/centerPassProbe.ts `runCenterPass`, the self-test's dispatch, over
// the plain data of transform/centerPass.ts `centerPassRun`) and
// each record is held against the CPU's float64 one for the same draw
// (transform/centerPass.ts `compareRecords`). The CPU's record is what the
// same draw gets with 15 draws, so the difference is the jump a route makes
// when its draw count crosses `GPU_MIN_DRAWS`, where the pass is used.
//
// Then a few draws' records, the GPU's and the CPU's, are read through the
// route's vertex kernel (routeReadback.ts `routeKernelWgsl`) with the eye at
// CS-921's offsets from the draw's image (0 m, 10 m, 1 km, 100 km and
// 1,000 km, in three directions): the center term the GPU draws with,
// against the float64 map less the eye. That is the error at the draw's
// center as drawn, in the route's units (meters at the Earth's surface for
// the routes that end there).
//
// A row passes when what the engine draws on the device keeps the bound:
// where its self-test chose the pass (`routeCenters: gpu-df64`), every record
// is within `CENTER_PASS_BOUND_M`'s fraction of its size; where it chose the
// CPU, the CPU's records are what is drawn, and the pass's error is reported
// and not used. The self-test's own row says which it chose.
//
// The cases, which name the built-ins, are in `src/transforms/routeCases.ts`.
// Not exported from the entry point: it is test support.
import {
  CENTER_PASS_BOUND_M,
  CENTER_PASS_RELATIVE,
  compareRecords,
  cpuRecords,
} from "./centerPass.ts";
import type { CompiledRoute, ParamRecord } from "./compile.ts";
import type { Route } from "./route.ts";
import {
  CENTER,
  INPUTS,
  JACOBIAN,
  offsetsOf,
  ROUTE_OUT_FLOATS,
  type Bound,
  type RouteCase,
  type Vec3,
} from "./routeReadback.ts";

/** One route's center pass case: its draws and the draws read with the eye away. */
export interface CenterPassReadbackCase {
  readonly name: string;
  /** The route's output units. */
  readonly units: string;
  /** Whether the output is meters at the Earth's surface (the errors are stated in meters there). */
  readonly earthMeters: boolean;
  readonly route: Route;
  /** Compiled with exact normals and its center pass (records one after another). */
  readonly compiled: CompiledRoute;
  /** The draws' centers, in the route's input frame: 16 or more. */
  readonly centers: readonly Vec3[];
  readonly values: ParamRecord;
  /** The CPU's float64 records for `centers`. */
  readonly cpu: Float32Array;
  /** Draws (indices into `centers`) also read through the vertex kernel with the eye away. */
  readonly eyeDraws: readonly number[];
  /** A draw's half-extent, for the vertex kernel's rows with the eye near. */
  readonly half: Vec3;
  /** The change's bound for the vertex kernel's rows (the route case's). */
  readonly position: Bound;
}

/** The eye's offsets from the draw's image: 0, then 10 m, 1 km, 100 km and 1,000 km in three directions (CS-921's). */
export function eyeOffsets(): Vec3[] {
  const directions: Vec3[] = [
    [1, 0, 0],
    [1 / 3, -2 / 3, 2 / 3],
    [-0.6, 0.48, -0.64],
  ];
  const out: Vec3[] = [[0, 0, 0]];
  for (const d of [10, 1e3, 1e5, 1e6]) {
    for (const v of directions) {
      out.push([d * v[0], d * v[1], d * v[2]]);
    }
  }
  return out;
}

/** Makes a case: `count` draws spread over ±`spread` about `center`, per axis. */
export function centerPassCase(spec: {
  name: string;
  units: string;
  earthMeters: boolean;
  route: Route;
  compiled: CompiledRoute;
  center: Vec3;
  spread: Vec3;
  half: Vec3;
  position: Bound;
  count?: number;
}): CenterPassReadbackCase {
  const count = spec.count ?? 32;
  // A fixed spread, the same on every run: no two draws share a center.
  const centers = Array.from({ length: count }, (_, k): Vec3 => [
    spec.center[0] + spec.spread[0] * Math.sin(2.3 * k + 0.4),
    spec.center[1] + spec.spread[1] * Math.sin(3.1 * k + 1.1),
    spec.center[2] + spec.spread[2] * Math.sin(1.3 * k + 2.2),
  ]);
  const values = spec.compiled.paramValues(spec.route);
  return {
    name: spec.name,
    units: spec.units,
    earthMeters: spec.earthMeters,
    route: spec.route,
    compiled: spec.compiled,
    centers,
    values,
    cpu: cpuRecords(spec.compiled, spec.route, centers, values),
    eyeDraws: [0, 7, 16, count - 1],
    half: spec.half,
    position: spec.position,
  };
}

/** Draw `i`'s record in `records` (one after another). */
export function recordOf(
  c: CenterPassReadbackCase,
  records: Float32Array,
  i: number,
): Float32Array {
  const n = c.compiled.perDrawLayout.floats;
  return records.slice(i * n, (i + 1) * n);
}

/**
 * The vertex kernel's case for draw `i` with `record` (the GPU's or the
 * CPU's): one row per eye offset, each with its own eye. Rows with the eye
 * within 1 km take a corner of the draw's box; farther, the draw's center
 * (as CS-921's eye-away cases do). The parts' bound against the float64 map
 * is the center pass's: the record is the pass's.
 */
export function eyeCase(
  c: CenterPassReadbackCase,
  i: number,
  record: Float32Array,
  which: "gpu" | "cpu",
): RouteCase {
  const center = c.centers[i]!;
  const image = c.route.forward(center);
  const offsets = offsetsOf(c.half);
  const away = eyeOffsets();
  return {
    name: `center pass: ${c.name}, draw ${i}, the ${which === "gpu" ? "GPU's" : "CPU's"} record, the eye away`,
    units: c.units,
    routes: [
      {
        route: c.route,
        compiled: c.compiled,
        center,
        image,
        eye: image,
        record,
        uniforms: c.compiled.fillUniforms(c.route, undefined, image),
      },
    ],
    rows: away.map((d, k): Vec3 =>
      Math.hypot(d[0], d[1], d[2]) <= 1e3 ? offsets[1 + k]! : [0, 0, 0],
    ),
    eyes: away.map((d): Vec3 => [
      image[0]! + d[0],
      image[1]! + d[1],
      image[2]! + d[2],
    ]),
    position: c.position,
    center: CENTER,
    inputs: { abs: INPUTS.abs, rel: CENTER_PASS_RELATIVE },
    jacobian: JACOBIAN,
  };
}

/** The largest center-term error at each eye distance (0, 10 m, 1 km, 100 km, 1,000 km). */
export interface EyeErrors {
  /** The eye's distance from the draw's image, in the route's units. */
  readonly distance: number;
  /** The largest |center term − (F(c) − eye)| with the GPU's records, over the draws, directions and axes. */
  gpu: number;
  /** The same with the CPU's records. */
  cpu: number;
}

/**
 * Folds one vertex kernel run (`routeOutStride` floats a row, one route)
 * into `errors`: each row's center term (the kernel's second vec3) against
 * the float64 map's image of the draw's center less the row's eye.
 */
export function foldEyeErrors(
  errors: EyeErrors[],
  rc: RouteCase,
  gpu: Float32Array,
  which: "gpu" | "cpu",
): void {
  const unit = rc.routes[0]!;
  const away = eyeOffsets();
  rc.rows.forEach((_, row) => {
    const eye = rc.eyes![row]!;
    const d = away[row]!;
    // Whole units: the three directions' 100 km differ in their last bit.
    const distance = Math.round(Math.hypot(d[0], d[1], d[2]));
    let entry = errors.find((e) => e.distance === distance);
    if (!entry) {
      entry = { distance, gpu: 0, cpu: 0 };
      errors.push(entry);
      errors.sort((a, b) => a.distance - b.distance);
    }
    for (let a = 0; a < 3; a++) {
      const drawn = gpu[ROUTE_OUT_FLOATS * row + 3 + a]!;
      const err = Math.abs(drawn - (unit.image[a]! - eye[a]!));
      entry[which] = Number.isNaN(err) ? Infinity : Math.max(entry[which], err);
    }
  });
}

/** A distribution's summary over the draws: each draw's largest error over its axes. */
export interface Spread {
  readonly max: number;
  readonly p50: number;
  readonly p90: number;
  readonly mean: number;
}

function spreadOf(values: Float64Array): Spread {
  const sorted = Float64Array.from(values).sort();
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  let sum = 0;
  for (const v of sorted) {
    sum += v;
  }
  return {
    max: sorted[sorted.length - 1] ?? 0,
    p50: at(0.5),
    p90: at(0.9),
    mean: sorted.length > 0 ? sum / sorted.length : 0,
  };
}

/** One center pass case's row in the Lab's results. */
export interface CenterPassRow {
  name: string;
  units: string;
  /** The device the pass ran on (the adapter's vendor, architecture and description). */
  device: string;
  draws: number;
  compileMessages: string[];
  /** The GPU's records against the CPU's: each draw's largest error, in `units`. */
  record: Spread & {
    /** The largest error over what the bound allows (`CENTER_PASS_RELATIVE` of the record's size). */
    worstRatio: number;
    /** The bound at the case's largest record, in `units`. */
    bound: number;
  };
  /** Whether the output is meters at the Earth's surface. */
  earthMeters: boolean;
  /** The center term as drawn, at each eye distance, with each path's records. */
  eyes: EyeErrors[];
  /** The vertex kernel's rows with the GPU's records: their worst ratio to the route cases' bounds (change, center, J). */
  eyeRowsWorstRatio: number;
  /** Whether the GPU's records keep the bound. */
  withinBound: boolean;
  /** The path the engine's self-test chose on this device. */
  enginePath: "gpu-df64" | "cpu-float64";
  /** What the engine draws on this device keeps the bound. */
  pass: boolean;
}

/** The row for `c`, from the GPU's records; the eye errors are folded in after. */
export function centerPassRow(
  c: CenterPassReadbackCase,
  gpu: Float32Array,
  device: string,
  enginePath: "gpu-df64" | "cpu-float64",
): CenterPassRow {
  const cmp = compareRecords(
    c.compiled,
    c.values,
    gpu,
    c.cpu,
    c.centers.length,
  );
  let largest = 0;
  c.centers.forEach((center) => {
    const image = c.route.forward(center);
    largest = Math.max(largest, Math.hypot(image[0]!, image[1]!, image[2]!));
  });
  const withinBound = cmp.worstRatio <= 1;
  return {
    name: `center pass: ${c.name}, ${c.centers.length} draws`,
    units: c.units,
    device,
    draws: c.centers.length,
    compileMessages: [],
    record: {
      ...spreadOf(cmp.errors),
      worstRatio: cmp.worstRatio,
      bound: CENTER_PASS_RELATIVE * largest,
    },
    earthMeters: c.earthMeters,
    eyes: [],
    eyeRowsWorstRatio: 0,
    withinBound,
    enginePath,
    pass: enginePath === "cpu-float64" || withinBound,
  };
}

/** The self-test's row: what it measured, and the path it chose. */
export interface CenterPassSelfTestRow {
  name: string;
  device: string;
  /** Within the bound, past it, or it couldn't run. */
  verdict: boolean | "unknown";
  /** Its largest error, in meters at the Earth's surface. */
  maxErrorM: number;
  worstRatio: number;
  /** The bound, in meters at the Earth's surface. */
  boundM: number;
  enginePath: "gpu-df64" | "cpu-float64";
  error?: string;
  /** It ran and answered. */
  pass: boolean;
}

export function selfTestRow(
  device: string,
  check: {
    pass: boolean | "unknown";
    verdict?: { maxErrorM: number; worstRatio: number };
    error?: string;
  },
): CenterPassSelfTestRow {
  return {
    name: "center pass: the engine's self-test",
    device,
    verdict: check.pass,
    maxErrorM: check.verdict?.maxErrorM ?? NaN,
    worstRatio: check.verdict?.worstRatio ?? NaN,
    boundM: CENTER_PASS_BOUND_M,
    enginePath: check.pass === true ? "gpu-df64" : "cpu-float64",
    ...(check.error !== undefined && { error: check.error }),
    pass: check.pass !== "unknown",
  };
}
