// USD's B-reps in the browser (CS-304; docs/design/breps-and-geometry-queries.md, "Order",
// step 8): NVIDIA's `BrepArray` schema (usd-brep's omniSolid layer) read
// from a composed stage into the engine's render form, with no kernel and
// no WebAssembly. The owner chose this path in CS-1737 (A): a subset reader
// composes the stage, and this adapter walks the schema's arrays. It is
// reader-neutral: it takes prims as plain objects (`UsdPrimLike`), which
// the TypeScript subset reader's prims are (spikes/usd-subset/, until CS-559
// promotes it), and so are any other reader's after a thin wrap.
//
// What it reads: every `BrepArray` prim under the root, and each b-rep one
// packs; regions, shells, faceuses, faces, loops, edgeuses, edges and
// vertices; NURBS, plane, cylinder, cone, sphere and torus surfaces (the
// schema's analytic parameterizations are the form's); NURBS, line, circle
// and ellipse edges; a face's outward side from its faceuse that bounds a
// void region. Lengths are scaled to meters by the stage's `metersPerUnit`.
//
// What it makes up: the schema's UV trim curves (`BrepCurveUvNurbAPI`) are
// optional, and usd-brep's samples carry none. Without them each use's
// pcurve is its edge projected onto the face's surface (closest points by
// Newton's method), as cubic pieces refined until their image is within the
// b-rep's tolerance of the closest points; the error made is added to the
// edge's tolerance. Where a loop's pcurves leave a gap in (u, v) at one
// point in space (a cone's apex), a pole closes it, as the SMLib reader's
// poles do. How far the file's own edges lie off its surfaces is measured
// (`offSurface`) and left to healing: a healer behind the seam in heal.ts
// widens tolerances to cover it, or a kernel's healer repairs it.
//
// What it refuses, per b-rep and with a reason in fixed words and indices,
// never the file's text: vertex loops, wire edges and point shells (nothing
// to draw), counts that disagree with the schema's, geometry that isn't
// finite (after scaling to meters, too) or doesn't make sense (knots that
// decrease, weights that aren't positive, axes or a line's direction that
// aren't unit length, axes that aren't orthogonal, a tolerance a 32-bit
// float can't hold or past the b-rep's extent), a projection that fails
// (a sphere's seam meridian into its pole, CS-1737's Dome), and a loop it
// can't close. Any other error the engine's own checks raise refuses the
// b-rep with one fixed reason, since its message may quote the file's
// numbers. It ignores the prim's transform (the caller places the form) and
// materials.
//
// Untrusted input (CS-1068): every count the file states is checked against
// the arrays present before it sizes anything, every loop the file drives
// and every allocation it sizes is charged to one `ContentBudget` before it
// runs, and every loop of the adapter's own (Newton steps, seeds, halvings)
// is bounded by a constant. Validating each form and healing it are charged
// to the same budget: the healer gets it in its context, and the healing
// seam's copy of the form and its validation of the result are charged too.
// Past the budget, the whole read stops with a `ContentLimitError`. A read
// at the budget's limit is several seconds of work, so a host reading files
// it doesn't trust runs it in a worker (CS-1792). This hardens the adapter,
// not the reader that composed the stage: the subset reader's own hardening
// is CS-1068's.
import { BrepBuilder, type BrepUse } from "./build.ts";
import type { BrepForm } from "./form.ts";
import {
  boundaryExtent,
  runHealer,
  type BrepHealReport,
  type BrepHealer,
} from "./heal.ts";
import { windLoop, type CurveUse } from "./loops.ts";
import { trimNurbsCurve, type NurbsCurve, type NurbsSurface } from "./nurbs.ts";
import { validateBrep, type BrepProblem } from "./validate.ts";
import { ContentBudget, ContentLimitError } from "../io/contentLimits.ts";

// ---------------------------------------------------------------- the input

/**
 * A composed prim, as any USD reader can give it: its path, its type, its
 * properties' values and its children. A value the adapter reads is a
 * number array (a typed array, an array of numbers, or the subset reader's
 * `{ kind: "array", data }` around one of those) or a token array (an array
 * of strings).
 *
 * @experimental
 */
export interface UsdPrimLike {
  readonly path: string;
  readonly typeName: string;
  readonly props: ReadonlyMap<string, { readonly value?: unknown }>;
  readonly children: readonly UsdPrimLike[];
}

/**
 * How `BrepSource.fromUsd` reads.
 *
 * @experimental
 */
export interface FromUsdOptions {
  /**
   * The stage's meters per unit. Required: the caller passes the stage's
   * `metersPerUnit`, or USD's fallback, 0.01 (centimeters), when the stage
   * doesn't set it. A missing, non-finite or non-positive value is refused
   * with a `TypeError`, since a guess reads a stage 100 times too small or
   * large without a sign.
   */
  readonly metersPerUnit: number;
  /** The work budget the read is charged to. Default: a fresh `ContentBudget`. */
  readonly budget?: ContentBudget;
  /** The forms' content version. Default 1. */
  readonly version?: number;
  /** A healer to run on each form read (heal.ts). Default: none. */
  readonly heal?: BrepHealer;
}

/**
 * One b-rep read.
 *
 * @experimental
 */
export interface UsdBrepRead {
  /** The prim's path, as the reader gave it: the file's own text, so a host escapes it before it shows it. */
  readonly prim: string;
  /** Which of the prim's b-reps, from 0. */
  readonly index: number;
  readonly form: BrepForm;
  /** The b-rep's tolerance as the file states it, m. */
  readonly tolerance: number;
  /** Uses whose pcurves were projected (0 when the file carried every one), and poles added. */
  readonly projectedUses: number;
  readonly poles: number;
  /** The largest error of a projected pcurve, m: how far its image strays from the closest points. Added to its edge's tolerance. */
  readonly projectionError: number;
  /** The farthest one of the file's edges lies from a face's surface, m: the file's own gap, left to healing. */
  readonly offSurface: number;
  /**
   * The validator's findings on `form`, charged to the read's budget: when a
   * healer ran, what it left (its report's `remaining`); else the form as
   * read, with the file's own gaps. Empty when the form validates.
   */
  readonly problems: readonly BrepProblem[];
  /** What the healer did, when one ran. */
  readonly heal?: BrepHealReport;
}

/**
 * A b-rep, or a whole prim (`index` −1), the adapter refused.
 *
 * @experimental
 */
export interface UsdBrepRefusal {
  /** The prim's path, as the reader gave it: the file's own text, so a host escapes it before it shows it. */
  readonly prim: string;
  readonly index: number;
  /** Fixed words and indices, never the file's text. */
  readonly reason: string;
}

/**
 * What `BrepSource.fromUsd` read and refused.
 *
 * @experimental
 */
export interface UsdBrepResult {
  /** The meters per unit the read used, as the caller passed it. */
  readonly metersPerUnit: number;
  readonly breps: readonly UsdBrepRead[];
  readonly refused: readonly UsdBrepRefusal[];
}

// ---------------------------------------------------------------- limits

/** How deep the prim tree is walked: as deep as glTF's node tree (MAX_GLTF_DEPTH). */
export const MAX_USD_PRIM_DEPTH = 1024;
/** A NURBS surface's order in u or v: degree 7, the form's patch limit. */
const MAX_SURFACE_ORDER = 8;
/** A NURBS edge's or UV curve's order: degree 3, the form's curve limit. */
const MAX_CURVE_ORDER = 4;
/** Newton steps per closest point. */
const NEWTON_STEPS = 24;
/** Grid seeds per direction for a use's first closest point, and how many of the best are refined. */
const SEED_GRID = 12;
const SEEDS_TRIED = 4;
/** The most halvings of a projected piece, and the most pieces in one pcurve. */
const PROJECT_DEPTH = 12;
const PROJECT_PIECES = 4096;
/** Pieces a pcurve starts from, at least, before refining. */
const PROJECT_START = 2;
/** How many of the b-rep's tolerances two use ends may be apart in space and still be joined. */
const JOIN_TOLERANCES = 10;
/** How far a surface's axes may stray from unit length and orthogonal: the validator's FRAME_TOLERANCE. */
const FRAME_TOLERANCE = 1e-6;
/** The work units one charged object stands for (about 128 bytes). */
const KEPT = 8;

type Vec3 = [number, number, number];

/** A reason the adapter refuses a b-rep, as fixed words and indices. */
class Refusal extends Error {}

function need(ok: boolean, reason: string): asserts ok {
  if (!ok) {
    throw new Refusal(reason);
  }
}

// ---------------------------------------------------------------- reading

/**
 * The number data of a value, checked, or undefined when it isn't a number
 * array. The subset reader's `{ kind: "array", data }` wraps its data one
 * level deep, never more: a wrapper inside a wrapper isn't a number array.
 */
function numberData(
  v: unknown,
  budget: ContentBudget,
  wrapped = false,
): ArrayLike<number> | undefined {
  if (
    v instanceof Float64Array ||
    v instanceof Float32Array ||
    v instanceof Int32Array ||
    v instanceof Uint32Array ||
    v instanceof Int16Array ||
    v instanceof Uint16Array ||
    v instanceof Int8Array ||
    v instanceof Uint8Array
  ) {
    return v;
  }
  if (typeof v === "object" && v !== null && "kind" in v && "data" in v) {
    const array = v as { kind: unknown; data: unknown };
    return array.kind === "array" && !wrapped
      ? numberData(array.data, budget, true)
      : undefined;
  }
  if (Array.isArray(v)) {
    budget.steps(v.length);
    for (const x of v) {
      if (typeof x !== "number") {
        return undefined;
      }
    }
    return v as number[];
  }
  return undefined;
}

/** A prim's properties as the schema names them, typed and charged. */
class Props {
  /** Number arrays already checked, by name, so a plain array is scanned and charged once. */
  private readonly checked = new Map<string, ArrayLike<number>>();

  constructor(
    private readonly prim: UsdPrimLike,
    private readonly budget: ContentBudget,
  ) {}

  private value(name: string): unknown {
    return this.prim.props.get(name)?.value;
  }

  /** A number array, without copying. Missing and optional: empty. */
  numbers(name: string, required = true): ArrayLike<number> {
    const known = this.checked.get(name);
    if (known) {
      return known;
    }
    const v = this.value(name);
    if (v === undefined && !required) {
      return [];
    }
    const data = numberData(v, this.budget);
    need(data !== undefined, `${name}: missing or not a number array`);
    this.budget.steps(KEPT);
    this.checked.set(name, data);
    return data;
  }

  /** A token array, without copying. Missing and optional: empty. */
  tokens(name: string, required = true): readonly string[] {
    const v = this.value(name);
    if (v === undefined && !required) {
      return [];
    }
    need(Array.isArray(v), `${name}: missing or not a token array`);
    this.budget.steps(v.length);
    for (const t of v) {
      need(typeof t === "string", `${name}: missing or not a token array`);
    }
    return v as string[];
  }

  /** Counts or indices, copied into a Uint32Array: whole numbers from 0 to 2^32 − 1. */
  uints(name: string, required = true): Uint32Array {
    const a = this.numbers(name, required);
    this.budget.bytes(a.length * 4);
    const out = new Uint32Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const x = a[i]!;
      need(
        Number.isInteger(x) && x >= 0 && x <= 0xffffffff,
        `${name}: entry ${i} isn't a count or an index`,
      );
      out[i] = x;
    }
    return out;
  }

  /** Finite numbers, copied and scaled. */
  finite(name: string, scale = 1, required = true): Float64Array {
    const a = this.numbers(name, required);
    this.budget.bytes(a.length * 8);
    const out = new Float64Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const x = a[i]! * scale;
      need(Number.isFinite(x), `${name}: entry ${i} isn't a finite number`);
      out[i] = x;
    }
    return out;
  }
}

/** The sum of counts, which must stay at or below `cap` (the length of the array they index). */
function sumWithin(counts: Uint32Array, cap: number, reason: string): number {
  let s = 0;
  for (let i = 0; i < counts.length; i++) {
    s += counts[i]!;
    need(s <= cap, reason);
  }
  return s;
}

/** Prefix sums: out[i] = a[0] + … + a[i − 1]. Its caller has bounded the total. */
function prefix(a: Uint32Array, budget: ContentBudget): Float64Array {
  budget.bytes((a.length + 1) * 8);
  const out = new Float64Array(a.length + 1);
  for (let i = 0; i < a.length; i++) {
    out[i + 1] = out[i]! + a[i]!;
  }
  return out;
}

/** Each entry's occurrence among entries with the same token. */
function occurrences(
  types: readonly string[],
  budget: ContentBudget,
): Uint32Array {
  budget.bytes(types.length * 4);
  const out = new Uint32Array(types.length);
  const seen = new Map<string, number>();
  for (let i = 0; i < types.length; i++) {
    const t = types[i]!;
    budget.steps(1 + Math.ceil(t.length / 8));
    const k = seen.get(t) ?? 0;
    if (k === 0) {
      budget.steps(KEPT);
    }
    seen.set(t, k + 1);
    out[i] = k;
  }
  return out;
}

/**
 * A packed NURBS list of one API: per entry its counts and orders, and where
 * its control points and knots start. Read once per prim.
 */
interface Packed {
  readonly counts: Uint32Array;
  readonly orders: Uint32Array;
  readonly pointAt: Float64Array;
  readonly knotAt: Float64Array;
  readonly knots: ArrayLike<number>;
  readonly points: ArrayLike<number>;
  readonly weights: ArrayLike<number>;
}

function packedCurves(
  p: Props,
  prefixName: string,
  dimension: 2 | 3,
  budget: ContentBudget,
): Packed {
  const counts = p.uints(`${prefixName}vertexCount`);
  const orders = p.uints(`${prefixName}order`);
  const knots = p.numbers(`${prefixName}knots`);
  const points = p.numbers(`${prefixName}controlVertices`);
  const weights = p.numbers(`${prefixName}weights`);
  need(
    counts.length === orders.length,
    `${prefixName}order: not one per curve`,
  );
  sumWithin(
    counts,
    Math.min(weights.length, points.length / dimension),
    `${prefixName}controlVertices: the curves' points run out`,
  );
  const withOrders = new Uint32Array(counts.length);
  for (let i = 0; i < counts.length; i++) {
    need(
      orders[i]! >= 2 && orders[i]! <= MAX_CURVE_ORDER,
      `${prefixName}order: entry ${i} isn't 2 to ${MAX_CURVE_ORDER}`,
    );
    withOrders[i] = counts[i]! + orders[i]!;
  }
  sumWithin(
    withOrders,
    knots.length,
    `${prefixName}knots: the curves' knots run out`,
  );
  return {
    counts,
    orders,
    pointAt: prefix(counts, budget),
    knotAt: prefix(withOrders, budget),
    knots,
    points,
    weights,
  };
}

/** Knots copied, finite and non-decreasing, clamped at the ends, sized to count and order. */
function knotsOf(
  all: ArrayLike<number>,
  at: number,
  count: number,
  order: number,
  what: string,
  budget: ContentBudget,
): Float64Array {
  need(count >= order, `${what}: fewer points than its order`);
  const n = count + order;
  budget.bytes(n * 8);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = all[at + i]!;
    need(Number.isFinite(k), `${what}: a knot isn't finite`);
    need(i === 0 || k >= out[i - 1]!, `${what}: knots decrease`);
    out[i] = k;
  }
  const degree = order - 1;
  need(out[count]! > out[degree]!, `${what}: empty parameter range`);
  for (let i = 0; i < degree; i++) {
    need(
      out[i] === out[degree] && out[count + 1 + i] === out[count],
      `${what}: knots aren't clamped at the ends`,
    );
  }
  return out;
}

/** Weights copied: finite and above 0. */
function weightsOf(
  all: ArrayLike<number>,
  at: number,
  n: number,
  what: string,
  budget: ContentBudget,
): Float64Array {
  budget.bytes(n * 8);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = all[at + i]!;
    need(Number.isFinite(w) && w > 0, `${what}: a weight isn't positive`);
    out[i] = w;
  }
  return out;
}

/**
 * The k-th curve of a packed list, as a NURBS of the given dimension, scaled:
 * by one factor, or by one per coordinate (a UV curve on an analytic face,
 * whose linear parameters are lengths and whose angles aren't).
 */
function packedCurveAt(
  list: Packed,
  k: number,
  dimension: 2 | 3,
  scale: number | readonly number[],
  what: string,
  budget: ContentBudget,
): NurbsCurve {
  need(k < list.counts.length, `${what}: fewer curves than the entries name`);
  const n = list.counts[k]!;
  const order = list.orders[k]!;
  const at = list.pointAt[k]!;
  const knots = knotsOf(list.knots, list.knotAt[k]!, n, order, what, budget);
  budget.bytes(n * dimension * 8);
  const points = new Float64Array(n * dimension);
  for (let i = 0; i < n * dimension; i++) {
    const s = typeof scale === "number" ? scale : scale[i % dimension]!;
    const x = list.points[at * dimension + i]! * s;
    need(Number.isFinite(x), `${what}: a control point isn't finite`);
    points[i] = x;
  }
  return {
    degree: order - 1,
    dimension,
    count: n,
    knots,
    points,
    weights: weightsOf(list.weights, at, n, what, budget),
  };
}

// ---------------------------------------------------------------- the prim's tables

/** A prim's topology arrays, checked against the schema's count rules. */
interface Tables {
  readonly p: Props;
  readonly scale: number;
  readonly breps: number;
  readonly tolerance: Float64Array;
  readonly regionAt: Float64Array;
  readonly shellAt: Float64Array;
  readonly faceuseAt: Float64Array;
  readonly regionVoid: Uint8Array;
  readonly faceuseFace: Uint32Array;
  readonly faceuseSame: Uint8Array;
  readonly surfaceType: readonly string[];
  readonly surfaceOccurrence: Uint32Array;
  readonly loopAt: Float64Array;
  readonly faceRange: Float64Array;
  readonly useAt: Float64Array;
  readonly edgeuseEdge: Uint32Array;
  readonly edgeuseSame: Uint8Array;
  readonly curveType: readonly string[];
  readonly curveOccurrence: Uint32Array;
  readonly edgeRange: Float64Array;
  readonly edgeVertices: Uint32Array;
  readonly positions: Float64Array;
  readonly uvApplied: boolean;
  /** Packed curves by their API's prefix, read on first use. */
  readonly packed: Map<string, Packed>;
  /** Packed NURBS surfaces, read on first use. */
  surfaces?: PackedSurfaces;
}

/** The packed NURBS surfaces: `Packed` holds u's counts, orders and knots; these hold v's. */
interface PackedSurfaces extends Packed {
  readonly vCounts: Uint32Array;
  readonly vOrders: Uint32Array;
  readonly vKnots: ArrayLike<number>;
  readonly vKnotAt: Float64Array;
}

/** "same" as 1, anything else as 0. */
function sameFlags(
  tokens: readonly string[],
  budget: ContentBudget,
): Uint8Array {
  budget.bytes(tokens.length);
  const out = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    out[i] = tokens[i] === "same" ? 1 : 0;
  }
  return out;
}

function readTables(p: Props, scale: number, budget: ContentBudget): Tables {
  const tolerance = p.finite("brep:intersectTol3d", scale);
  const regionCount = p.uints("brep:regionCount");
  const breps = regionCount.length;
  need(tolerance.length === breps, "brep:intersectTol3d: not one per b-rep");
  const shellCount = p.uints("region:shellCount");
  const regionType = p.tokens("region:type");
  need(
    sumWithin(
      regionCount,
      shellCount.length,
      "brep:regionCount: more regions than region:shellCount names",
    ) === shellCount.length,
    "region:shellCount: not one per region",
  );
  need(
    regionType.length === shellCount.length,
    "region:type: not one per region",
  );
  const faceuseCount = p.uints("shell:faceuseCount");
  const wireCount = p.uints("shell:wireEdgeCount");
  need(
    sumWithin(
      shellCount,
      faceuseCount.length,
      "region:shellCount: more shells than shell:faceuseCount names",
    ) === faceuseCount.length,
    "shell:faceuseCount: not one per shell",
  );
  need(
    wireCount.length === faceuseCount.length,
    "shell:wireEdgeCount: not one per shell",
  );
  for (let i = 0; i < wireCount.length; i++) {
    need(wireCount[i] === 0, "wire edges: not read (nothing to draw)");
  }
  const faceuseFace = p.uints("faceuse:faceIndex");
  const faceuseSame = sameFlags(p.tokens("faceuse:orientationType"), budget);
  need(
    sumWithin(
      faceuseCount,
      faceuseFace.length,
      "shell:faceuseCount: more faceuses than faceuse:faceIndex names",
    ) === faceuseFace.length,
    "faceuse:faceIndex: not one per faceuse",
  );
  need(
    faceuseSame.length === faceuseFace.length,
    "faceuse:orientationType: not one per faceuse",
  );
  const surfaceType = p.tokens("face:surfaceType");
  const faces = surfaceType.length;
  need(faceuseFace.length === 2 * faces, "faceuses: not two per face");
  const loopCount = p.uints("face:loopCount");
  const faceRange = p.finite("face:range");
  need(loopCount.length === faces, "face:loopCount: not one per face");
  need(faceRange.length === 4 * faces, "face:range: not two (u, v) per face");
  const edgeuseCount = p.uints("loop:edgeuseCount");
  need(
    sumWithin(
      loopCount,
      edgeuseCount.length,
      "face:loopCount: more loops than loop:edgeuseCount names",
    ) === edgeuseCount.length,
    "loop:edgeuseCount: not one per loop",
  );
  for (let i = 0; i < edgeuseCount.length; i++) {
    need(edgeuseCount[i] !== 0, "vertex loops: not read");
  }
  const edgeuseEdge = p.uints("edgeuse:edgeIndex");
  const edgeuseSame = sameFlags(p.tokens("edgeuse:orientationType"), budget);
  need(
    sumWithin(
      edgeuseCount,
      edgeuseEdge.length,
      "loop:edgeuseCount: more edgeuses than edgeuse:edgeIndex names",
    ) === edgeuseEdge.length,
    "edgeuse:edgeIndex: not one per edgeuse",
  );
  need(
    edgeuseSame.length === edgeuseEdge.length,
    "edgeuse:orientationType: not one per edgeuse",
  );
  const curveType = p.tokens("edge:curveType");
  const edges = curveType.length;
  const edgeRange = p.finite("edge:range");
  const edgeVertices = p.uints("edge:vertexIndices");
  need(edgeRange.length === 2 * edges, "edge:range: not two per edge");
  need(
    edgeVertices.length === 2 * edges,
    "edge:vertexIndices: not two per edge",
  );
  const positions = p.finite("brep:vertexPoint:point:position", scale);
  const vertices = positions.length / 3;
  need(Number.isInteger(vertices), "vertex positions: not three per vertex");
  for (let i = 0; i < faceuseFace.length; i++) {
    need(faceuseFace[i]! < faces, "faceuse:faceIndex: out of range");
  }
  for (let i = 0; i < edgeuseEdge.length; i++) {
    need(edgeuseEdge[i]! < edges, "edgeuse:edgeIndex: out of range");
  }
  for (let i = 0; i < edgeVertices.length; i++) {
    need(edgeVertices[i]! < vertices, "edge:vertexIndices: out of range");
  }
  budget.bytes(regionType.length);
  const regionVoid = new Uint8Array(regionType.length);
  for (let i = 0; i < regionType.length; i++) {
    regionVoid[i] = regionType[i] === "voidRegion" ? 1 : 0;
  }
  // UV trim curves, when the file has them (packed in edgeuse order).
  const uvApplied = p.numbers("brep:curveUv:nurb:order", false).length > 0;
  budget.steps(KEPT * 8);
  return {
    p,
    scale,
    breps,
    tolerance,
    regionAt: prefix(regionCount, budget),
    shellAt: prefix(shellCount, budget),
    faceuseAt: prefix(faceuseCount, budget),
    regionVoid,
    faceuseFace,
    faceuseSame,
    surfaceType,
    surfaceOccurrence: occurrences(surfaceType, budget),
    loopAt: prefix(loopCount, budget),
    faceRange,
    useAt: prefix(edgeuseCount, budget),
    edgeuseEdge,
    edgeuseSame,
    curveType,
    curveOccurrence: occurrences(curveType, budget),
    edgeRange,
    edgeVertices,
    positions,
    uvApplied,
    packed: new Map(),
  };
}

/** A packed list, read once per prim. */
function packedOf(
  t: Tables,
  prefixName: string,
  dimension: 2 | 3,
  budget: ContentBudget,
): Packed {
  let list = t.packed.get(prefixName);
  if (!list) {
    list = packedCurves(t.p, prefixName, dimension, budget);
    t.packed.set(prefixName, list);
  }
  return list;
}

// ---------------------------------------------------------------- geometry

/** A surface the projector evaluates over its (u, v) box. Every evaluation is charged. */
interface SurfaceEval {
  point(u: number, v: number): Vec3;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  closedU: boolean;
  closedV: boolean;
}

/** The knot span holding u (Piegl and Tiller A2.1) in non-decreasing knots, clamped to the range. */
function findSpan(
  count: number,
  p: number,
  u: number,
  knots: ArrayLike<number>,
): number {
  if (u >= knots[count]!) {
    let s = count - 1;
    while (s > p && knots[s] === knots[s + 1]) {
      s--;
    }
    return s;
  }
  if (u <= knots[p]!) {
    return p;
  }
  let low = p;
  let high = count;
  let mid = (low + high) >> 1;
  // Halving: at most 53 steps for any count a float can index.
  for (let i = 0; i < 64 && (u < knots[mid]! || u >= knots[mid + 1]!); i++) {
    if (u < knots[mid]!) {
      high = mid;
    } else {
      low = mid;
    }
    mid = (low + high) >> 1;
  }
  return mid;
}

/** Cox–de Boor basis functions at u in span `span` (Piegl and Tiller A2.2), into `out`, with scratch `left` and `right`. */
function basis(
  span: number,
  u: number,
  p: number,
  knots: ArrayLike<number>,
  out: Float64Array,
  left: Float64Array,
  right: Float64Array,
): void {
  out[0] = 1;
  for (let j = 1; j <= p; j++) {
    left[j] = u - knots[span + 1 - j]!;
    right[j] = knots[span + j]! - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const temp = out[r]! / (right[r + 1]! + left[j - r]!);
      out[r] = saved + right[r + 1]! * temp;
      saved = left[j - r]! * temp;
    }
    out[j] = saved;
  }
}

function nurbsEval(s: NurbsSurface, budget: ContentBudget): SurfaceEval {
  const { degreeU: pu, degreeV: pv, countU, countV, knotsU, knotsV } = s;
  const nu = new Float64Array(pu + 1);
  const nv = new Float64Array(pv + 1);
  const scratch = new Float64Array(4 * (Math.max(pu, pv) + 1));
  const left = scratch.subarray(0, Math.max(pu, pv) + 1);
  const right = scratch.subarray(
    Math.max(pu, pv) + 1,
    2 * (Math.max(pu, pv) + 1),
  );
  // A unit is about 50 ns: a bilinear point costs 5, a bicubic one 14.
  const cost =
    Math.ceil(((pu + 1) * (pv + 1) + (pu + 1) ** 2 + (pv + 1) ** 2) / 4) + 2;
  return {
    u0: knotsU[pu]!,
    u1: knotsU[countU]!,
    v0: knotsV[pv]!,
    v1: knotsV[countV]!,
    closedU: false,
    closedV: false,
    point(u, v) {
      budget.steps(cost);
      const su = findSpan(countU, pu, u, knotsU);
      const sv = findSpan(countV, pv, v, knotsV);
      basis(su, u, pu, knotsU, nu, left, right);
      basis(sv, v, pv, knotsV, nv, left, right);
      let x = 0;
      let y = 0;
      let z = 0;
      let w = 0;
      for (let j = 0; j <= pv; j++) {
        for (let i = 0; i <= pu; i++) {
          const k = (sv - pv + j) * countU + (su - pu + i);
          const weight = (s.weights ? s.weights[k]! : 1) * nu[i]! * nv[j]!;
          x += weight * s.points[k * 3]!;
          y += weight * s.points[k * 3 + 1]!;
          z += weight * s.points[k * 3 + 2]!;
          w += weight;
        }
      }
      return [x / w, y / w, z / w];
    },
  };
}

/** An analytic surface in the schema's (and the form's) parameterization. */
interface Analytic {
  kind: "plane" | "cylinder" | "cone" | "sphere" | "torus";
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  a: number;
  b: number;
}

function analyticEval(
  s: Analytic,
  range: ArrayLike<number>,
  budget: ContentBudget,
): SurfaceEval {
  const { origin: o, x, y, z, a, b } = s;
  const at = (rx: number, ry: number, rz: number): Vec3 => [
    o[0] + rx * x[0] + ry * y[0] + rz * z[0],
    o[1] + rx * x[1] + ry * y[1] + rz * z[1],
    o[2] + rx * x[2] + ry * y[2] + rz * z[2],
  ];
  const tanB = Math.tan(b);
  return {
    u0: range[0]!,
    v0: range[1]!,
    u1: range[2]!,
    v1: range[3]!,
    closedU: false,
    closedV: false,
    point(u, v) {
      budget.steps(2);
      switch (s.kind) {
        case "plane":
          return at(u, v, 0);
        case "cylinder":
          return at(a * Math.cos(u), a * Math.sin(u), v);
        case "cone": {
          const r = a + v * tanB;
          return at(r * Math.cos(u), r * Math.sin(u), v);
        }
        case "sphere":
          return at(
            a * Math.cos(v) * Math.cos(u),
            a * Math.cos(v) * Math.sin(u),
            a * Math.sin(v),
          );
        case "torus": {
          const r = a + b * Math.cos(v);
          return at(r * Math.cos(u), r * Math.sin(u), b * Math.sin(v));
        }
      }
    },
  };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
}

/** Whether z and x are unit length and orthogonal, as the form's frames must be. */
function orthonormal(z: Vec3, x: Vec3): boolean {
  return (
    Math.abs(dot(z, z) - 1) <= FRAME_TOLERANCE &&
    Math.abs(dot(x, x) - 1) <= FRAME_TOLERANCE &&
    Math.abs(dot(z, x)) <= FRAME_TOLERANCE
  );
}

/**
 * An exact rational quadratic NURBS for an elliptic arc over [t0, t1] radians
 * (a circle when rx = ry), in pieces of at most a quarter turn. Its caller
 * allows a full turn and a hair more (round-off), so the count is clamped to
 * 4: a piece is then a hair past a quarter turn, which the weights still
 * describe exactly.
 */
function ellipseArc(
  center: Vec3,
  x: Vec3,
  y: Vec3,
  rx: number,
  ry: number,
  t0: number,
  t1: number,
): NurbsCurve {
  const pieces = Math.min(
    4,
    Math.max(1, Math.ceil((t1 - t0) / (Math.PI / 2) - 1e-9)),
  );
  const step = (t1 - t0) / pieces;
  const w = Math.cos(step / 2);
  const at = (t: number, scale: number): number[] => {
    const c = (rx * Math.cos(t)) / scale;
    const s = (ry * Math.sin(t)) / scale;
    return [0, 1, 2].map((k) => center[k]! + c * x[k]! + s * y[k]!);
  };
  // The middle control point is the arc's tangent intersection: the point at
  // the middle angle, pushed out by 1 / cos(step / 2), about the center.
  const points: number[] = [...at(t0, 1)];
  const weights: number[] = [1];
  const knots: number[] = [t0, t0, t0];
  for (let i = 0; i < pieces; i++) {
    const a = t0 + i * step;
    points.push(...at(a + step / 2, w), ...at(a + step, 1));
    weights.push(w, 1);
    if (i < pieces - 1) {
      knots.push(a + step, a + step);
    }
  }
  knots.push(t1, t1, t1);
  return {
    degree: 2,
    dimension: 3,
    count: weights.length,
    knots: Float64Array.from(knots),
    points: Float64Array.from(points),
    weights: Float64Array.from(weights),
  };
}

/** A 3D curve to project: a point at t over [t0, t1]. Every evaluation is charged. */
interface CurveEval {
  point(t: number): Vec3;
  readonly t0: number;
  readonly t1: number;
}

function curveEval(c: NurbsCurve, budget: ContentBudget): CurveEval {
  const n = new Float64Array(c.degree + 1);
  const left = new Float64Array(c.degree + 1);
  const right = new Float64Array(c.degree + 1);
  const cost = Math.ceil((c.degree + 1) ** 2 / 4) + 2;
  return {
    t0: c.knots[c.degree]!,
    t1: c.knots[c.count]!,
    point(t) {
      budget.steps(cost);
      const s = findSpan(c.count, c.degree, t, c.knots);
      basis(s, t, c.degree, c.knots, n, left, right);
      let x = 0;
      let y = 0;
      let z = 0;
      let w = 0;
      for (let i = 0; i <= c.degree; i++) {
        const k = s - c.degree + i;
        const weight = (c.weights ? c.weights[k]! : 1) * n[i]!;
        x += weight * c.points[k * 3]!;
        y += weight * c.points[k * 3 + 1]!;
        z += weight * c.points[k * 3 + 2]!;
        w += weight;
      }
      return [x / w, y / w, z / w];
    },
  };
}

// ---------------------------------------------------------------- projection

/** The surface's partial derivatives at (u, v), by central differences kept in the box. */
function partials(surface: SurfaceEval, u: number, v: number): [Vec3, Vec3] {
  const { u0, u1, v0, v1 } = surface;
  const hu = (u1 - u0) * 1e-7;
  const hv = (v1 - v0) * 1e-7;
  const ua = Math.max(u0, u - hu);
  const ub = Math.min(u1, u + hu);
  const va = Math.max(v0, v - hv);
  const vb = Math.min(v1, v + hv);
  const su = surface.point(ub, v);
  const sa = surface.point(ua, v);
  const sv = surface.point(u, vb);
  const sb = surface.point(u, va);
  return [
    [
      (su[0] - sa[0]) / (ub - ua),
      (su[1] - sa[1]) / (ub - ua),
      (su[2] - sa[2]) / (ub - ua),
    ],
    [
      (sv[0] - sb[0]) / (vb - va),
      (sv[1] - sb[1]) / (vb - va),
      (sv[2] - sb[2]) / (vb - va),
    ],
  ];
}

/** The closest point's (u, v) on the surface to p, by Gauss–Newton from a seed, kept in the box. */
function closest(
  surface: SurfaceEval,
  p: Vec3,
  seed: [number, number],
): [number, number] {
  const { u0, u1, v0, v1 } = surface;
  let [u, v] = seed;
  for (let step = 0; step < NEWTON_STEPS; step++) {
    const s = surface.point(u, v);
    const [du, dv] = partials(surface, u, v);
    const r: Vec3 = [p[0] - s[0], p[1] - s[1], p[2] - s[2]];
    const a = dot(du, du);
    const b = dot(du, dv);
    const c = dot(dv, dv);
    const ru = dot(du, r);
    const rv = dot(dv, r);
    const det = a * c - b * b;
    let dU: number;
    let dV: number;
    if (Math.abs(det) > 1e-30 * Math.max(1, a * c)) {
      dU = (c * ru - b * rv) / det;
      dV = (a * rv - b * ru) / det;
    } else {
      // Degenerate (a pole): move along whichever direction has length.
      dU = a > 1e-30 ? ru / a : 0;
      dV = c > 1e-30 ? rv / c : 0;
    }
    const nu = Math.min(u1, Math.max(u0, u + dU));
    const nv = Math.min(v1, Math.max(v0, v + dV));
    const moved = Math.abs(nu - u) / (u1 - u0) + Math.abs(nv - v) / (v1 - v0);
    u = nu;
    v = nv;
    if (!(moved >= 1e-14)) {
      break;
    }
  }
  return [u, v];
}

/**
 * The closest point to p, from the best few seeds of a grid over the
 * surface's box. More than one, because on a closed surface the seam's two
 * sides are the same points, and a seed on the wrong side can't cross it.
 */
function seedFor(surface: SurfaceEval, p: Vec3): [number, number] {
  const seeds: { d: number; q: [number, number] }[] = [];
  for (let j = 0; j <= SEED_GRID; j++) {
    for (let i = 0; i <= SEED_GRID; i++) {
      const u = surface.u0 + ((surface.u1 - surface.u0) * i) / SEED_GRID;
      const v = surface.v0 + ((surface.v1 - surface.v0) * j) / SEED_GRID;
      seeds.push({ d: distance(surface.point(u, v), p), q: [u, v] });
    }
  }
  seeds.sort((a, b) => a.d - b.d);
  let best: [number, number] = seeds[0]!.q;
  let bestD = Infinity;
  for (const seed of seeds.slice(0, SEEDS_TRIED)) {
    const q = closest(surface, p, seed.q);
    const d = distance(surface.point(q[0], q[1]), p);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/**
 * A projected pcurve: cubic pieces in (u, v), C¹ where the edge is. `ts`
 * holds the pieces' breaks along the edge (pieces + 1), and `uv` their
 * Bézier control points, 3 per piece plus the last, in the edge's direction.
 */
interface Projected {
  ts: number[];
  uv: [number, number][];
  /** How far the pcurve's image strays from the best it could be (the closest points), m. */
  error: number;
  /** How far the edge itself lies from the surface, m: the file's own gap, which no pcurve closes. */
  offSurface: number;
}

/** The (u, v) velocity that follows the curve's tangent: (JᵀJ)⁻¹Jᵀ·C′, or undefined at a pole. */
function uvTangent(
  surface: SurfaceEval,
  q: [number, number],
  d: Vec3,
): [number, number] | undefined {
  const [du, dv] = partials(surface, q[0], q[1]);
  const a = dot(du, du);
  const b = dot(du, dv);
  const c = dot(dv, dv);
  const det = a * c - b * b;
  if (!(Math.abs(det) > 1e-12 * a * c)) {
    return undefined;
  }
  const ru = dot(du, d);
  const rv = dot(dv, d);
  return [(c * ru - b * rv) / det, (a * rv - b * ru) / det];
}

/**
 * The edge's curve projected onto the surface, as cubic Hermite pieces in
 * (u, v): each piece through the closest points at its ends, with the (u, v)
 * velocities that follow the curve there (one-sided, inside the piece), so
 * pieces may break at the curve's own knots. A piece is halved, at most
 * PROJECT_DEPTH times and to at most PROJECT_PIECES pieces, until the
 * surface's image of it is within `tolerance` of the closest points at seven
 * points. Closest points follow the curve outward from its middle, so a
 * curve stays on one side of a seam.
 */
function project(
  surface: SurfaceEval,
  curve: CurveEval,
  breaks: readonly number[],
  tolerance: number,
  budget: ContentBudget,
): Projected {
  const { t0, t1 } = curve;
  const nodes = breaks.length >= 2 ? [...breaks] : [t0, t1];
  // At least PROJECT_START pieces to start, so seeds stay close.
  while (nodes.length <= PROJECT_START) {
    let longest = 0;
    for (let i = 1; i < nodes.length - 1; i++) {
      if (nodes[i + 1]! - nodes[i]! > nodes[longest + 1]! - nodes[longest]!) {
        longest = i;
      }
    }
    nodes.splice(longest + 1, 0, (nodes[longest]! + nodes[longest + 1]!) / 2);
  }
  budget.bytes(nodes.length * 32);
  const at: [number, number][] = new Array<[number, number]>(nodes.length);
  const mid = nodes.length >> 1;
  at[mid] = seedFor(surface, curve.point(nodes[mid]!));
  for (let i = mid + 1; i < nodes.length; i++) {
    at[i] = closest(surface, curve.point(nodes[i]!), at[i - 1]!);
  }
  for (let i = mid - 1; i >= 0; i--) {
    at[i] = closest(surface, curve.point(nodes[i]!), at[i + 1]!);
  }
  // An end on a closed surface's seam takes the side its neighbor is on.
  for (const [axis, closed, lo, hi] of [
    [0, surface.closedU, surface.u0, surface.u1],
    [1, surface.closedV, surface.v0, surface.v1],
  ] as const) {
    if (!closed) {
      continue;
    }
    const eps = (hi - lo) * 1e-6;
    for (const [end, near] of [
      [0, 1],
      [nodes.length - 1, nodes.length - 2],
    ] as const) {
      const q = at[end]!;
      if (Math.abs(q[axis] - lo) < eps || Math.abs(q[axis] - hi) < eps) {
        const n = at[near]![axis];
        q[axis] = Math.abs(n - lo) < Math.abs(n - hi) ? lo : hi;
      }
    }
  }
  const span = t1 - t0;
  const derivative = (t: number, side: 1 | -1): Vec3 => {
    const h = span * 1e-7;
    const a = side > 0 ? t : t - h;
    const b = side > 0 ? t + h : t;
    const pa = curve.point(a);
    const pb = curve.point(b);
    return [(pb[0] - pa[0]) / h, (pb[1] - pa[1]) / h, (pb[2] - pa[2]) / h];
  };
  const bezier = (p: [number, number][], s: number): [number, number] => {
    const r = 1 - s;
    const b0 = r * r * r;
    const b1 = 3 * r * r * s;
    const b2 = 3 * r * s * s;
    const b3 = s * s * s;
    return [
      b0 * p[0]![0] + b1 * p[1]![0] + b2 * p[2]![0] + b3 * p[3]![0],
      b0 * p[0]![1] + b1 * p[1]![1] + b2 * p[2]![1] + b3 * p[3]![1],
    ];
  };
  const ts: number[] = [nodes[0]!];
  const uv: [number, number][] = [at[0]!];
  let error = 0;
  let offSurface = 0;
  let pieces = 0;
  const piece = (
    a: number,
    b: number,
    qa: [number, number],
    qb: [number, number],
    depth: number,
  ): void => {
    const third = (b - a) / 3;
    const chord: [number, number] = [
      (qb[0] - qa[0]) / (b - a),
      (qb[1] - qa[1]) / (b - a),
    ];
    const ta = uvTangent(surface, qa, derivative(a, 1)) ?? chord;
    const tb = uvTangent(surface, qb, derivative(b, -1)) ?? chord;
    const p: [number, number][] = [
      qa,
      [qa[0] + third * ta[0], qa[1] + third * ta[1]],
      [qb[0] - third * tb[0], qb[1] - third * tb[1]],
      qb,
    ];
    // The pcurve's image against the closest points' image: the edge may
    // itself lie off the surface (the file's gap), which refining can't help.
    let worst = 0;
    for (let k = 1; k < 8; k++) {
      const s = k / 8;
      const q = bezier(p, s);
      const c = curve.point(a + (b - a) * s);
      const best = closest(surface, c, q);
      const image = surface.point(q[0], q[1]);
      const ideal = surface.point(best[0], best[1]);
      worst = Math.max(worst, distance(image, ideal));
      offSurface = Math.max(offSurface, distance(ideal, c));
    }
    if (
      worst > tolerance &&
      depth < PROJECT_DEPTH &&
      pieces + (nodes.length - 1) < PROJECT_PIECES
    ) {
      const m = (a + b) / 2;
      const qm = closest(surface, curve.point(m), bezier(p, 0.5));
      piece(a, m, qa, qm, depth + 1);
      piece(m, b, qm, qb, depth + 1);
      return;
    }
    // A NaN anywhere (a pole on the path) poisons the error, and the caller refuses.
    error = Number.isNaN(worst) ? NaN : Math.max(error, worst);
    pieces++;
    budget.bytes(64);
    uv.push(p[1]!, p[2]!, qb);
    ts.push(b);
  };
  for (let i = 0; i < nodes.length - 1; i++) {
    piece(nodes[i]!, nodes[i + 1]!, at[i]!, at[i + 1]!, 0);
  }
  for (let i = 0; i < ts.length; i++) {
    const q = uv[i * 3]!;
    offSurface = Math.max(
      offSurface,
      distance(surface.point(q[0], q[1]), curve.point(ts[i]!)),
    );
  }
  return { ts, uv, error, offSurface };
}

/** Whether the surface closes on itself across u (or v): its two boundary lines meet. */
function closedIn(
  surface: SurfaceEval,
  axis: 0 | 1,
  tolerance: number,
): boolean {
  for (const s of [0.1, 0.5, 0.9]) {
    const a =
      axis === 0
        ? surface.point(surface.u0, surface.v0 + (surface.v1 - surface.v0) * s)
        : surface.point(surface.u0 + (surface.u1 - surface.u0) * s, surface.v0);
    const b =
      axis === 0
        ? surface.point(surface.u1, surface.v0 + (surface.v1 - surface.v0) * s)
        : surface.point(surface.u0 + (surface.u1 - surface.u0) * s, surface.v1);
    if (!(distance(a, b) <= tolerance)) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------- surfaces and edges

interface EdgeGeometry {
  readonly curve?: NurbsCurve;
  readonly eval: CurveEval;
  /** Where a projected pcurve may break: the curve's distinct knots. */
  readonly breaks: readonly number[];
}

/** A curve's distinct knot values over its range, ends included. */
function knotBreaks(c: NurbsCurve): number[] {
  const out: number[] = [];
  for (let i = c.degree; i <= c.count; i++) {
    const k = c.knots[i]!;
    if (out[out.length - 1] !== k) {
      out.push(k);
    }
  }
  return out;
}

/** Distinct spans of clamped, non-decreasing knots. */
function spans(knots: Float64Array, degree: number, count: number): number {
  let n = 0;
  for (let i = degree; i < count; i++) {
    if (knots[i + 1]! > knots[i]!) {
      n++;
    }
  }
  return n;
}

/** The k-th NURBS surface of the prim, checked, in the form's u-fastest order, scaled. */
function nurbsSurfaceAt(
  t: Tables,
  k: number,
  budget: ContentBudget,
): NurbsSurface {
  const P = "brep:surface:nurb:";
  let list = t.surfaces;
  if (!list) {
    const p = t.p;
    const uCount = p.uints(`${P}uVertexCount`);
    const vCount = p.uints(`${P}vVertexCount`);
    const uOrder = p.uints(`${P}uOrder`);
    const vOrder = p.uints(`${P}vOrder`);
    const knotsU = p.numbers(`${P}uKnots`);
    const knotsV = p.numbers(`${P}vKnots`);
    const cvs = p.numbers(`${P}controlVertices`);
    const weights = p.numbers(`${P}weights`);
    const n = uCount.length;
    need(
      vCount.length === n && uOrder.length === n && vOrder.length === n,
      "NURBS surfaces: counts and orders not one per surface",
    );
    const cap = Math.min(cvs.length / 3, weights.length);
    budget.bytes(n * 16);
    const points = new Uint32Array(n);
    const withU = new Uint32Array(n);
    const withV = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      need(
        uOrder[i]! >= 2 &&
          uOrder[i]! <= MAX_SURFACE_ORDER &&
          vOrder[i]! >= 2 &&
          vOrder[i]! <= MAX_SURFACE_ORDER,
        `NURBS surface ${i}: order not 2 to ${MAX_SURFACE_ORDER}`,
      );
      const count = uCount[i]! * vCount[i]!;
      need(count <= cap, "NURBS surfaces: control vertices run out");
      points[i] = count;
      withU[i] = uCount[i]! + uOrder[i]!;
      withV[i] = vCount[i]! + vOrder[i]!;
    }
    sumWithin(points, cap, "NURBS surfaces: control vertices run out");
    sumWithin(withU, knotsU.length, "NURBS surfaces: u knots run out");
    sumWithin(withV, knotsV.length, "NURBS surfaces: v knots run out");
    list = {
      counts: uCount,
      orders: uOrder,
      pointAt: prefix(points, budget),
      knotAt: prefix(withU, budget),
      knots: knotsU,
      points: cvs,
      weights,
      vCounts: vCount,
      vOrders: vOrder,
      vKnots: knotsV,
      vKnotAt: prefix(withV, budget),
    };
    t.surfaces = list;
  }
  need(k < list.counts.length, "NURBS surfaces: fewer than the faces name");
  const cu = list.counts[k]!;
  const cv = list.vCounts[k]!;
  const ou = list.orders[k]!;
  const ov = list.vOrders[k]!;
  const at = list.pointAt[k]!;
  const what = `NURBS surface ${k}`;
  const knotsU = knotsOf(list.knots, list.knotAt[k]!, cu, ou, what, budget);
  const knotsV = knotsOf(list.vKnots, list.vKnotAt[k]!, cv, ov, what, budget);
  // What the split into patches will make, charged before anything is made.
  const patches = spans(knotsU, ou - 1, cu) * spans(knotsV, ov - 1, cv);
  budget.bytes(patches * (ou * ov * 4 + 8) * 8);
  budget.steps(cu * cv * (ou + ov) * 4);
  budget.bytes(cu * cv * 32);
  // The schema's control vertices are row-major with U as rows: (iu, iv) at
  // iu·vCount + iv. The form's NURBS run u fastest: (iu, iv) at iv·uCount + iu.
  const points = new Float64Array(cu * cv * 3);
  const w = new Float64Array(cu * cv);
  for (let iu = 0; iu < cu; iu++) {
    for (let iv = 0; iv < cv; iv++) {
      const from = at + iu * cv + iv;
      const to = iv * cu + iu;
      for (let c = 0; c < 3; c++) {
        const x = list.points[from * 3 + c]! * t.scale;
        need(Number.isFinite(x), `${what}: a control point isn't finite`);
        points[to * 3 + c] = x;
      }
      const weight = list.weights[from]!;
      need(
        Number.isFinite(weight) && weight > 0,
        `${what}: a weight isn't positive`,
      );
      w[to] = weight;
    }
  }
  return {
    degreeU: ou - 1,
    degreeV: ov - 1,
    countU: cu,
    countV: cv,
    knotsU,
    knotsV,
    points,
    weights: w,
  };
}

const ANALYTIC: Readonly<Record<string, Analytic["kind"]>> = {
  BrepSurfacePlaneAPI: "plane",
  BrepSurfaceCylinderAPI: "cylinder",
  BrepSurfaceConeAPI: "cone",
  BrepSurfaceSphereAPI: "sphere",
  BrepSurfaceTorusAPI: "torus",
};

/** The i-th 3-vector, scaled (a length) or not (a direction), finite after scaling. */
function vec(a: ArrayLike<number>, i: number, what: string, scale = 1): Vec3 {
  need((i + 1) * 3 <= a.length, `${what}: fewer than the faces or edges name`);
  const out: Vec3 = [
    a[i * 3]! * scale,
    a[i * 3 + 1]! * scale,
    a[i * 3 + 2]! * scale,
  ];
  need(out.every(Number.isFinite), `${what}: not finite`);
  return out;
}

/** The i-th number, scaled (a length) or not (an angle), finite after scaling. */
function scalar(
  a: ArrayLike<number>,
  i: number,
  what: string,
  scale = 1,
): number {
  need(i < a.length, `${what}: fewer than the faces or edges name`);
  const x = a[i]! * scale;
  need(Number.isFinite(x), `${what}: not finite`);
  return x;
}

function analyticAt(t: Tables, type: string, k: number): Analytic {
  const name = Object.hasOwn(ANALYTIC, type) ? ANALYTIC[type] : undefined;
  need(name !== undefined, "face:surfaceType: not a surface the schema names");
  const p = t.p;
  const s = t.scale;
  const P = `brep:surface:${name}:`;
  const origin = vec(
    p.numbers(P + (name === "sphere" ? "center" : "origin")),
    k,
    `${name} origin`,
    s,
  );
  const z = vec(p.numbers(`${P}axis`), k, `${name} axis`);
  const x = vec(p.numbers(`${P}refDirection`), k, `${name} refDirection`);
  need(
    orthonormal(z, x),
    `${name} surface: axes aren't unit length and orthogonal`,
  );
  const y = cross(z, x);
  let a = 0;
  let b = 0;
  if (name === "cylinder" || name === "sphere") {
    a = scalar(p.numbers(`${P}radius`), k, `${name} radius`, s);
    need(a > 0, `${name} surface: radius not positive`);
  } else if (name === "cone") {
    a = scalar(p.numbers(`${P}radius`), k, "cone radius", s);
    b = scalar(p.numbers(`${P}semiAngle`), k, "cone semiAngle");
    need(
      a >= 0 && Math.abs(b) < Math.PI / 2,
      "cone surface: radius or half-angle out of range",
    );
  } else if (name === "torus") {
    a = scalar(p.numbers(`${P}majorRadius`), k, "torus majorRadius", s);
    b = scalar(p.numbers(`${P}minorRadius`), k, "torus minorRadius", s);
    need(a > 0 && b > 0, "torus surface: radii not positive");
  }
  return { kind: name, origin, x, y, z, a, b };
}

function edgeAt(t: Tables, e: number, budget: ContentBudget): EdgeGeometry {
  const p = t.p;
  const type = t.curveType[e]!;
  const k = t.curveOccurrence[e]!;
  const r0 = t.edgeRange[e * 2]!;
  const r1 = t.edgeRange[e * 2 + 1]!;
  need(r1 > r0, "edge:range: empty");
  budget.steps(KEPT * 4);
  if (type === "BrepCurve3dNurbAPI") {
    const list = packedOf(t, "brep:edge3dNurb:curve3d:nurb:", 3, budget);
    const full = packedCurveAt(list, k, 3, t.scale, `NURBS edge ${e}`, budget);
    budget.steps(full.count * 16);
    const curve = trimNurbsCurve(full, r0, r1);
    return { curve, eval: curveEval(curve, budget), breaks: knotBreaks(curve) };
  }
  if (type === "BrepCurve3dLineAPI") {
    const P = "brep:edge3dLine:curve3d:line:";
    // Unit speed in file units: the parameter scales with the units, so the
    // direction must be unit length, as the schema's line is.
    const s = t.scale;
    const o = vec(p.numbers(`${P}origin`), k, "line origin", s);
    const d = vec(p.numbers(`${P}direction`), k, "line direction");
    need(
      Math.abs(dot(d, d) - 1) <= FRAME_TOLERANCE,
      "line edge: direction isn't unit length",
    );
    const s0 = r0 * s;
    const s1 = r1 * s;
    need(
      Number.isFinite(s0) && Number.isFinite(s1) && s1 > s0,
      "line edge: range not finite",
    );
    return {
      eval: {
        t0: s0,
        t1: s1,
        point: (u) => {
          budget.steps(1);
          return [o[0] + u * d[0], o[1] + u * d[1], o[2] + u * d[2]];
        },
      },
      breaks: [s0, s1],
    };
  }
  if (type === "BrepCurve3dCircleAPI" || type === "BrepCurve3dEllipseAPI") {
    const circle = type === "BrepCurve3dCircleAPI";
    const P = circle
      ? "brep:edge3dCircle:curve3d:circle:"
      : "brep:edge3dEllipse:curve3d:ellipse:";
    const s = t.scale;
    const c = vec(p.numbers(`${P}center`), k, "arc center", s);
    const z = vec(p.numbers(`${P}axis`), k, "arc axis");
    const x = vec(p.numbers(`${P}refDirection`), k, "arc refDirection");
    need(
      orthonormal(z, x),
      "circle or ellipse: axes aren't unit length and orthogonal",
    );
    const rx = scalar(
      p.numbers(circle ? `${P}radius` : `${P}xRadius`),
      k,
      "arc radius",
      s,
    );
    const ry = circle
      ? rx
      : scalar(p.numbers(`${P}yRadius`), k, "arc radius", s);
    need(rx > 0 && ry > 0, "circle or ellipse: radius not positive");
    // At most a full turn (and round-off), so the arc is at most 4 pieces.
    need(
      r1 - r0 <= 2 * Math.PI * (1 + 1e-9),
      "circle or ellipse: range past a full turn",
    );
    const curve = ellipseArc(c, x, cross(z, x), rx, ry, r0, r1);
    return { curve, eval: curveEval(curve, budget), breaks: knotBreaks(curve) };
  }
  throw new Refusal("edge:curveType: not a curve the schema names");
}

// ---------------------------------------------------------------- building

/** A use's pcurve in (u, v), with where it starts and ends. */
interface PlannedUse {
  edge: number;
  reversed: boolean;
  /** Projected: cubic pieces' control points; from the file: its ends only. */
  uv: [number, number][];
  ts: number[];
  /** The file's own UV trim curve, in the use's direction, when it has one. */
  file?: NurbsCurve;
}

/** A clamped curve's start or end point in (u, v). */
function curveEnd(c: NurbsCurve, end: boolean): [number, number] {
  const i = end ? c.count - 1 : 0;
  return [c.points[i * 2]!, c.points[i * 2 + 1]!];
}

interface Built {
  form: BrepForm;
  tolerance: number;
  projectionError: number;
  offSurface: number;
  projected: number;
  poles: number;
}

function buildOne(
  t: Tables,
  b: number,
  version: number,
  budget: ContentBudget,
): Built {
  const tolerance = t.tolerance[b]!;
  need(tolerance > 0, "brep:intersectTol3d: not positive");
  // The form keeps tolerances as 32-bit floats: one that rounds to 0 or to
  // infinity there isn't a tolerance it can hold.
  const stored = Math.fround(tolerance);
  need(
    stored > 0 && Number.isFinite(stored),
    "brep:intersectTol3d: doesn't fit a 32-bit float",
  );
  // This b-rep's regions, shells and faceuses.
  const r0 = t.regionAt[b]!;
  const r1 = t.regionAt[b + 1]!;
  const f0 = t.faceuseAt[t.shellAt[r0]!]!;
  const f1 = t.faceuseAt[t.shellAt[r1]!]!;
  budget.bytes((f1 - f0) * 2);
  const faceuseVoid = new Uint8Array(f1 - f0);
  for (let r = r0; r < r1; r++) {
    for (let s = t.shellAt[r]!; s < t.shellAt[r + 1]!; s++) {
      budget.steps(1);
      faceuseVoid.fill(
        t.regionVoid[r]!,
        t.faceuseAt[s]! - f0,
        t.faceuseAt[s + 1]! - f0,
      );
    }
  }
  // Faces this b-rep's faceuses name, and each one's outward side: 1 the
  // surface's normal side, 0 the other, 2 not known.
  const outward = new Map<number, number>();
  for (let f = f0; f < f1; f++) {
    budget.steps(KEPT);
    const face = t.faceuseFace[f]!;
    if (faceuseVoid[f - f0]) {
      outward.set(face, t.faceuseSame[f]!);
    } else if (!outward.has(face)) {
      outward.set(face, 2);
    }
  }
  budget.bytes(outward.size * 8);
  const faceList = Float64Array.from(outward.keys()).sort();
  need(faceList.length > 0, "a b-rep with no faces");

  const builder = new BrepBuilder({ version });
  const vertexIndex = new Map<number, number>();
  const vertexOf = (v: number): number => {
    let i = vertexIndex.get(v);
    if (i === undefined) {
      budget.steps(KEPT * 2);
      i = builder.vertex(t.positions.subarray(v * 3, v * 3 + 3), {
        tolerance,
        id: `v${v}`,
      });
      vertexIndex.set(v, i);
    }
    return i;
  };
  const geometry = new Map<number, EdgeGeometry>();
  const edgeError = new Map<number, number>();
  const plans: { face: number; surface: SurfaceEval; loops: PlannedUse[][] }[] =
    [];
  let worst = 0;
  let offSurface = 0;
  let projected = 0;
  let poles = 0;
  const uvList = t.uvApplied
    ? packedOf(t, "brep:curveUv:nurb:", 2, budget)
    : undefined;
  if (uvList) {
    need(
      uvList.counts.length === t.edgeuseEdge.length,
      "UV curves: not one per edgeuse",
    );
  }

  // Surfaces, then every use's pcurve (edges are added after, with their
  // tolerance raised by the projection's error).
  const surfaceOf = new Map<number, number>();
  for (const face of faceList) {
    budget.steps(KEPT * 4);
    const type = t.surfaceType[face]!;
    const k = t.surfaceOccurrence[face]!;
    let surface: SurfaceEval;
    // How the file's UV curves on this face scale: a NURBS face's (u, v) are
    // knot values, which don't; an analytic face's lengths do (below).
    let uvScale: readonly [number, number] = [1, 1];
    if (type === "BrepSurfaceNurbAPI") {
      const s = nurbsSurfaceAt(t, k, budget);
      surface = nurbsEval(s, budget);
      surfaceOf.set(face, builder.nurbsSurface(s));
    } else {
      const a = analyticAt(t, type, k);
      // Linear parameters are lengths and scale with the units; angles don't.
      const linearU = a.kind === "plane";
      const linearV =
        a.kind === "plane" || a.kind === "cylinder" || a.kind === "cone";
      uvScale = [linearU ? t.scale : 1, linearV ? t.scale : 1];
      const r = t.faceRange.subarray(face * 4, face * 4 + 4);
      const range = [
        r[0]! * uvScale[0],
        r[1]! * uvScale[1],
        r[2]! * uvScale[0],
        r[3]! * uvScale[1],
      ];
      need(
        range.every(Number.isFinite),
        `face:range: face ${face} isn't finite`,
      );
      need(
        range[2]! > range[0]! && range[3]! > range[1]!,
        `face:range: face ${face} has an empty range`,
      );
      surface = analyticEval(a, range, budget);
      const index = {
        plane: () => builder.plane(a.origin, a.x, a.y),
        cylinder: () => builder.cylinder(a.origin, a.x, a.y, a.a),
        cone: () => builder.cone(a.origin, a.x, a.y, a.a, a.b),
        sphere: () => builder.sphere(a.origin, a.x, a.y, a.a),
        torus: () => builder.torus(a.origin, a.x, a.y, a.a, a.b),
      }[a.kind]();
      surfaceOf.set(face, index);
    }
    surface.closedU = closedIn(surface, 0, tolerance);
    surface.closedV = closedIn(surface, 1, tolerance);
    const loops: PlannedUse[][] = [];
    for (let l = t.loopAt[face]!; l < t.loopAt[face + 1]!; l++) {
      const loop: PlannedUse[] = [];
      for (let u = t.useAt[l]!; u < t.useAt[l + 1]!; u++) {
        budget.steps(KEPT);
        const e = t.edgeuseEdge[u]!;
        let g = geometry.get(e);
        if (!g) {
          g = edgeAt(t, e, budget);
          geometry.set(e, g);
        }
        if (uvList) {
          const file = packedCurveAt(
            uvList,
            u,
            2,
            uvScale,
            `UV curve ${u}`,
            budget,
          );
          loop.push({
            edge: e,
            reversed: !t.edgeuseSame[u],
            uv: [curveEnd(file, false), curveEnd(file, true)],
            ts: [],
            file,
          });
          continue;
        }
        const made = project(surface, g.eval, g.breaks, tolerance, budget);
        need(
          Number.isFinite(made.error) && Number.isFinite(made.offSurface),
          `projecting an edge onto face ${face} failed (a pole on its path)`,
        );
        projected++;
        worst = Math.max(worst, made.error);
        offSurface = Math.max(offSurface, made.offSurface);
        // The edge's tolerance covers the projection's own error; the
        // file's gap (offSurface) is reported, and left to healing.
        edgeError.set(e, Math.max(edgeError.get(e) ?? 0, made.error));
        const reversed = !t.edgeuseSame[u];
        if (reversed) {
          // Run backwards over the same range: t becomes t0 + t1 − t.
          const ends = made.ts[0]! + made.ts[made.ts.length - 1]!;
          made.ts = made.ts.map((x) => ends - x).reverse();
          made.uv.reverse();
        }
        loop.push({ edge: e, reversed, uv: made.uv, ts: made.ts });
      }
      fixSeams(loop, surface);
      loops.push(loop);
    }
    plans.push({ face, surface, loops });
  }

  // Edges, with the projection's error added to their tolerance.
  const edgeIndex = new Map<number, number>();
  for (const [e, g] of geometry) {
    budget.steps(KEPT * 2);
    const start = vertexOf(t.edgeVertices[e * 2]!);
    const end = vertexOf(t.edgeVertices[e * 2 + 1]!);
    edgeIndex.set(
      e,
      builder.edge(start, end, {
        ...(g.curve ? { curve: g.curve } : {}),
        tolerance: tolerance + (edgeError.get(e) ?? 0),
        id: `e${e}`,
      }),
    );
  }

  for (const plan of plans) {
    const faceLoops: BrepUse[][] = [];
    for (const loop of plan.loops) {
      const s = plan.surface;
      // Where one use ends and the next starts: within the tolerance in
      // space, the two pcurve ends are joined at their middle in (u, v); a
      // gap in (u, v) whose whole span maps to one point is a pole, closed
      // by a zero-length edge, as the SMLib reader's poles are.
      const poleAfter: boolean[] = [];
      for (let i = 0; i < loop.length; i++) {
        const use = loop[i]!;
        const next = loop[(i + 1) % loop.length]!;
        const a = use.uv[use.uv.length - 1]!;
        const c = next.uv[0]!;
        const uvGap =
          Math.abs(a[0] - c[0]) / (s.u1 - s.u0) +
          Math.abs(a[1] - c[1]) / (s.v1 - s.v0);
        poleAfter.push(false);
        if (uvGap <= 1e-12) {
          continue;
        }
        const pa = s.point(a[0], a[1]);
        const pc = s.point(c[0], c[1]);
        const apart = distance(pa, pc);
        need(
          apart <= JOIN_TOLERANCES * tolerance,
          `a loop doesn't close: face ${plan.face}, after use ${i}`,
        );
        // A pole: a gap of a real share of the (u, v) box, all of it at one point.
        const degenerate = [0.25, 0.5, 0.75].every(
          (f) =>
            distance(
              s.point(a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f),
              pa,
            ) <=
            JOIN_TOLERANCES * tolerance,
        );
        if (uvGap > 1e-3 && degenerate) {
          poleAfter[i] = true;
        } else {
          // Projected pcurves are joined; a file's own curves are kept as given.
          const middle: [number, number] = [
            (a[0] + c[0]) / 2,
            (a[1] + c[1]) / 2,
          ];
          if (!use.file) {
            a[0] = middle[0];
            a[1] = middle[1];
          }
          if (!next.file) {
            c[0] = middle[0];
            c[1] = middle[1];
          }
          worst = Math.max(worst, apart / 2);
          for (const e of [use.edge, next.edge]) {
            edgeError.set(e, Math.max(edgeError.get(e) ?? 0, apart / 2));
          }
        }
      }
      const uses: CurveUse[] = [];
      let points = 0;
      for (let i = 0; i < loop.length; i++) {
        const use = loop[i]!;
        const pcurve = use.file ?? cubicPcurve(use.uv, use.ts);
        points += pcurve.count;
        uses.push({
          edge: edgeIndex.get(use.edge)!,
          reversed: use.reversed,
          pcurve,
        });
        if (poleAfter[i]) {
          const next = loop[(i + 1) % loop.length]!;
          const vertex = vertexOf(
            t.edgeVertices[use.edge * 2 + (use.reversed ? 0 : 1)]!,
          );
          const pole = builder.edge(vertex, vertex, { tolerance });
          uses.push({
            edge: pole,
            reversed: false,
            pcurve: polyline([use.uv[use.uv.length - 1]!, next.uv[0]!]),
          });
          poles++;
        }
      }
      // Winding samples each use 16 times, through its points; the builder splits each.
      budget.steps(points * 40);
      budget.bytes(points * 48);
      faceLoops.push(windLoop(uses, faceLoops.length === 0));
    }
    const side = outward.get(plan.face);
    builder.face(surfaceOf.get(plan.face)!, faceLoops, {
      reversed: side === 0,
      id: `f${plan.face}`,
    });
  }
  // The edges' tolerances, raised by the joins found after they were added.
  const form = builder.build();
  // A tolerance past the b-rep's whole size says nothing about its shape.
  budget.steps(form.vertexPosition.length + form.curves3.points.length);
  need(
    tolerance <= boundaryExtent(form),
    "brep:intersectTol3d: past the b-rep's extent",
  );
  for (const [e, i] of edgeIndex) {
    const raised = tolerance + (edgeError.get(e) ?? 0);
    if (raised > form.edgeTolerance[i]!) {
      form.edgeTolerance[i] = Math.fround(raised * (1 + 1e-6));
    }
  }
  return {
    form,
    tolerance,
    projectionError: worst,
    offSurface,
    projected,
    poles,
  };
}

/**
 * On a surface closed across u (or v), a use that runs along the seam
 * projects to either side, u0 or u1. Each such use takes the side its
 * neighbors in the loop meet it on: the next use's start, else the previous
 * use's end.
 */
function fixSeams(loop: PlannedUse[], surface: SurfaceEval): void {
  for (const [axis, closed, lo, hi] of [
    [0, surface.closedU, surface.u0, surface.u1],
    [1, surface.closedV, surface.v0, surface.v1],
  ] as const) {
    if (!closed) {
      continue;
    }
    const eps = (hi - lo) * 1e-6;
    const onSeam = (use: PlannedUse) =>
      use.uv.every((q) => Math.abs(q[axis] - lo) < eps) ||
      use.uv.every((q) => Math.abs(q[axis] - hi) < eps);
    // A file's own UV curves are already on their side of the seam.
    const seam = loop.map((use) => !use.file && onSeam(use));
    const n = loop.length;
    loop.forEach((use, i) => {
      if (!seam[i]) {
        return;
      }
      const next = loop[(i + 1) % n]!;
      const previous = loop[(i - 1 + n) % n]!;
      let target: number | undefined;
      if (!seam[(i + 1) % n]) {
        target = next.uv[0]![axis];
      } else if (!seam[(i - 1 + n) % n]) {
        target = previous.uv[previous.uv.length - 1]![axis];
      }
      if (target === undefined) {
        return;
      }
      const side = Math.abs(target - lo) < Math.abs(target - hi) ? lo : hi;
      for (const q of use.uv) {
        q[axis] = side;
      }
    });
  }
}

/** Cubic pieces in (u, v) (3 control points per piece plus the last) as a degree-3 NURBS with a triple knot at each break. */
function cubicPcurve(
  uv: readonly (readonly [number, number])[],
  ts: readonly number[],
): NurbsCurve {
  const pieces = ts.length - 1;
  if (uv.length !== pieces * 3 + 1) {
    throw new Error("cubicPcurve: control points don't fit the breaks");
  }
  const knots: number[] = [ts[0]!, ts[0]!, ts[0]!, ts[0]!];
  for (let i = 1; i < pieces; i++) {
    knots.push(ts[i]!, ts[i]!, ts[i]!);
  }
  knots.push(ts[pieces]!, ts[pieces]!, ts[pieces]!, ts[pieces]!);
  const points = new Float64Array(uv.length * 2);
  uv.forEach((q, i) => {
    points[i * 2] = q[0];
    points[i * 2 + 1] = q[1];
  });
  return {
    degree: 3,
    dimension: 2,
    count: uv.length,
    knots: Float64Array.from(knots),
    points,
  };
}

/** A polyline in (u, v) as a degree-1 NURBS, with one knot per point. */
function polyline(uv: readonly (readonly [number, number])[]): NurbsCurve {
  const n = uv.length;
  const knots = new Float64Array(n + 2);
  for (let i = 0; i < n; i++) {
    knots[i + 1] = i;
  }
  knots[n + 1] = n - 1;
  const points = new Float64Array(n * 2);
  uv.forEach((q, i) => {
    points[i * 2] = q[0];
    points[i * 2 + 1] = q[1];
  });
  return { degree: 1, dimension: 2, count: n, knots, points };
}

// ---------------------------------------------------------------- the source

/** Every BrepArray prim under `root`, depth first, at most MAX_USD_PRIM_DEPTH deep. */
function brepArrayPrims(
  root: UsdPrimLike,
  budget: ContentBudget,
): UsdPrimLike[] {
  const out: UsdPrimLike[] = [];
  const stack: { prim: UsdPrimLike; depth: number }[] = [
    { prim: root, depth: 0 },
  ];
  while (stack.length > 0) {
    const { prim, depth } = stack.pop()!;
    budget.steps(KEPT);
    if (prim.typeName === "BrepArray") {
      out.push(prim);
    }
    const children = prim.children;
    if (children.length === 0) {
      continue;
    }
    if (depth + 1 > MAX_USD_PRIM_DEPTH) {
      throw new ContentLimitError(
        "MAX_USD_PRIM_DEPTH",
        `USD prim depth past MAX_USD_PRIM_DEPTH (${MAX_USD_PRIM_DEPTH})`,
      );
    }
    budget.bytes(children.length * 16);
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ prim: children[i]!, depth: depth + 1 });
    }
  }
  return out;
}

/** Why the engine's own checks (the builder's, the NURBS code's) turned a b-rep down: fixed words, since their messages may quote the file's numbers. */
const ENGINE_REFUSED = "the engine's checks refused its geometry";

/**
 * The reason an error refuses one b-rep, in fixed words and indices, or
 * undefined when it stops the whole read (a `ContentLimitError`). Only the
 * adapter's own refusals keep their words; anything else gets one fixed reason.
 */
function refusalReason(error: unknown): string | undefined {
  if (error instanceof ContentLimitError) {
    return undefined;
  }
  return error instanceof Refusal ? error.message : ENGINE_REFUSED;
}

/**
 * USD's B-reps as render forms: every `BrepArray` prim under `root` (the
 * stage's pseudo-root, or any prim), each b-rep it packs read into a form,
 * then healed when a healer is given, and validated. A b-rep the adapter
 * can't read is refused with a reason and the rest are read; past the work
 * budget the whole read stops with a `ContentLimitError`.
 */
async function fromUsd(
  root: UsdPrimLike,
  options: FromUsdOptions,
): Promise<UsdBrepResult> {
  const scale = options?.metersPerUnit;
  if (typeof scale !== "number" || !(scale > 0 && Number.isFinite(scale))) {
    throw new TypeError(
      "BrepSource.fromUsd: options.metersPerUnit is required and must be a positive, finite number (the stage's, or USD's fallback 0.01)",
    );
  }
  const budget = options.budget ?? new ContentBudget();
  const version = options.version ?? 1;
  const breps: UsdBrepRead[] = [];
  const refused: UsdBrepRefusal[] = [];
  for (const prim of brepArrayPrims(root, budget)) {
    let tables: Tables;
    try {
      tables = readTables(new Props(prim, budget), scale, budget);
    } catch (error) {
      const reason = refusalReason(error);
      if (reason === undefined) {
        throw error;
      }
      refused.push({ prim: prim.path, index: -1, reason });
      continue;
    }
    for (let b = 0; b < tables.breps; b++) {
      let built: Built;
      try {
        built = buildOne(tables, b, version, budget);
      } catch (error) {
        // A refusal, or a NURBS the engine's own checks turn down: either
        // way, this b-rep only.
        const reason = refusalReason(error);
        if (reason === undefined) {
          throw error;
        }
        refused.push({ prim: prim.path, index: b, reason });
        continue;
      }
      let form = built.form;
      let heal: BrepHealReport | undefined;
      if (options.heal) {
        const healed = await runHealer(options.heal, form, {
          tolerance: built.tolerance,
          budget,
        });
        form = healed.form;
        heal = healed.report;
      }
      // The validator's findings, charged: what healing left, or the form as read.
      const problems = heal ? heal.remaining : validateBrep(form, budget);
      breps.push({
        prim: prim.path,
        index: b,
        form,
        tolerance: built.tolerance,
        projectedUses: built.projected,
        poles: built.poles,
        projectionError: built.projectionError,
        offSurface: built.offSurface,
        problems,
        ...(heal ? { heal } : {}),
      });
    }
  }
  return { metersPerUnit: scale, breps, refused };
}

/**
 * Sources of b-reps for `World.addBrep` (a working name, from the design
 * note): today USD's `BrepArray`, read in the page's thread or a worker. A
 * host reading files it doesn't trust reads them in a worker (CS-1792).
 *
 * @experimental
 */
export const BrepSource = { fromUsd } as const;
