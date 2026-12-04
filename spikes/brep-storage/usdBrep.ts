// USD's B-reps without OpenUSD (CS-576): NVIDIA's `BrepArray` schema
// (usd-brep's omniSolid layer) read from a stage the TypeScript subset
// reader composed (spikes/usd-subset/), and built into the engine's render
// form with `BrepBuilder`. No kernel and no WebAssembly: the schema is plain
// arrays, so a reader is a walk over them.
//
// What it reads: one or more b-reps packed in a prim; regions, shells,
// faceuses, faces, loops, edgeuses, edges and vertices; NURBS, plane,
// cylinder, cone, sphere and torus surfaces (the schema's analytic
// parameterizations are the form's); NURBS, line, circle and ellipse edges;
// a face's outward side from its faceuse that bounds a void region, as the
// SMLib reader takes it.
//
// What it makes up: the schema's UV trim curves (`BrepCurveUvNurbAPI`) are
// optional, and usd-brep's samples carry none, so each use's pcurve is the
// edge projected onto the face's surface (closest points by Newton's method),
// as a polyline refined until its image is within the b-rep's tolerance of
// the edge; the error made is added to the edge's tolerance. A pcurve the
// file does carry is used as it is. Where a loop's pcurves leave a gap in
// (u, v) at one point in space (a cone's apex), a pole closes it, as the
// SMLib reader's poles do.
//
// What it refuses, with a reason: vertex loops, wire edges and point shells
// (nothing to draw), a b-rep whose counts disagree with the schema's, and
// any loop it can't close. It ignores the prim's transform (the caller
// places the form) and materials. Spike code; not part of any package.
import {
  BrepBuilder,
  type BrepForm,
  type BrepUse,
  type NurbsCurve,
  type NurbsSurface,
} from "../../packages/core/src/brep/index.ts";
import { windLoop, type CurveUse } from "../../packages/core/src/brep/loops.ts";
import { trimNurbsCurve } from "../../packages/core/src/brep/nurbs.ts";
import type { Prim, Stage } from "../usd-subset/compose.ts";
import { isArray, type Value } from "../usd-subset/layer.ts";

/** What reading one BrepArray prim gave. */
export interface UsdBrepResult {
  readonly prim: string;
  /** One per b-rep in the prim that read; refused ones are in `refused`. */
  readonly forms: BrepForm[];
  readonly refused: { brep: number; reason: string }[];
  /** The largest pcurve projection error, m: how far a pcurve's image strays from the closest points (0 when the file carried every pcurve). */
  readonly projectionError: number;
  /** The farthest an edge lies from a face's surface, m: the file's own gap. */
  readonly offSurface: number;
  /** Uses whose pcurves were projected, and poles added. */
  readonly projectedUses: number;
  readonly poles: number;
}

/** A reason the reader refuses a b-rep, as a value, never with the file's text. */
class Refusal extends Error {}

/** Newton steps per closest point: a constant bound. */
const NEWTON_STEPS = 24;
/** Grid seeds per direction for the first closest point of a use. */
const SEED_GRID = 12;
/** The most halvings of a projected pcurve's interval, and the most points in one. */
const PROJECT_DEPTH = 12;
const PROJECT_POINTS = 4096;
/** How many of the b-rep's tolerances two use ends may be apart in space and still be joined. */
const JOIN_TOLERANCES = 10;
/** Pieces a pcurve starts from, at least, before refining. */
const PROJECT_START = 2;

type Vec3 = [number, number, number];

// ---------------------------------------------------------------- reading

/** A prim's properties as the schema names them, typed. */
class Props {
  private readonly prim: Prim;
  constructor(prim: Prim) {
    this.prim = prim;
  }

  private value(name: string): Value | undefined {
    return this.prim.props.get(name)?.value;
  }

  numbers(name: string, required = true): ArrayLike<number> {
    const v = this.value(name);
    if (isArray(v)) {
      return v.data;
    }
    if (Array.isArray(v) && v.length === 0) {
      return [];
    }
    if (v === undefined && !required) {
      return [];
    }
    throw new Refusal(`${name}: missing or not a number array`);
  }

  tokens(name: string, required = true): string[] {
    const v = this.value(name);
    if (Array.isArray(v) && v.every((t) => typeof t === "string")) {
      return v as string[];
    }
    if (v === undefined && !required) {
      return [];
    }
    throw new Refusal(`${name}: missing or not a token array`);
  }
}

function uints(a: ArrayLike<number>, name: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    if (!(Number.isInteger(x) && x >= 0)) {
      throw new Refusal(`${name}: entry ${i} isn't a count or an index`);
    }
    out.push(x);
  }
  return out;
}

function sum(a: readonly number[]): number {
  let s = 0;
  for (const x of a) {
    s += x;
  }
  return s;
}

/** Prefix sums: out[i] = a[0] + … + a[i − 1]. */
function prefix(a: readonly number[]): number[] {
  const out = [0];
  for (const x of a) {
    out.push(out[out.length - 1]! + x);
  }
  return out;
}

function need(ok: boolean, reason: string): void {
  if (!ok) {
    throw new Refusal(reason);
  }
}

/** Occurrence index of each entry among entries with the same token. */
function occurrences(types: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return types.map((t) => {
    const k = seen.get(t) ?? 0;
    seen.set(t, k + 1);
    return k;
  });
}

// ---------------------------------------------------------------- geometry

/** A surface the projector can evaluate, over its (u, v) box. */
interface SurfaceEval {
  point(u: number, v: number): Vec3;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  /** Whether the surface closes on itself across u (or v). */
  closedU?: boolean;
  closedV?: boolean;
}

/** Cox–de Boor basis functions at u in span `span` (Piegl and Tiller A2.2). */
function basis(
  span: number,
  u: number,
  p: number,
  knots: ArrayLike<number>,
  out: Float64Array,
): void {
  const left = new Float64Array(p + 1);
  const right = new Float64Array(p + 1);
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

/** The knot span holding u (Piegl and Tiller A2.1), clamped to the range. */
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
  while (u < knots[mid]! || u >= knots[mid + 1]!) {
    if (u < knots[mid]!) {
      high = mid;
    } else {
      low = mid;
    }
    mid = (low + high) >> 1;
  }
  return mid;
}

function nurbsEval(s: NurbsSurface): SurfaceEval {
  const { degreeU: pu, degreeV: pv, countU, countV, knotsU, knotsV } = s;
  const nu = new Float64Array(pu + 1);
  const nv = new Float64Array(pv + 1);
  return {
    u0: knotsU[pu]!,
    u1: knotsU[countU]!,
    v0: knotsV[pv]!,
    v1: knotsV[countV]!,
    point(u, v) {
      const su = findSpan(countU, pu, u, knotsU);
      const sv = findSpan(countV, pv, v, knotsV);
      basis(su, u, pu, knotsU, nu);
      basis(sv, v, pv, knotsV, nv);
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

function analyticEval(s: Analytic, range: readonly number[]): SurfaceEval {
  const { origin: o, x, y, z, a, b } = s;
  const at = (rx: number, ry: number, rz: number): Vec3 => [
    o[0] + rx * x[0] + ry * y[0] + rz * z[0],
    o[1] + rx * x[1] + ry * y[1] + rz * z[1],
    o[2] + rx * x[2] + ry * y[2] + rz * z[2],
  ];
  const point = (u: number, v: number): Vec3 => {
    switch (s.kind) {
      case "plane":
        return at(u, v, 0);
      case "cylinder":
        return at(a * Math.cos(u), a * Math.sin(u), v);
      case "cone": {
        const r = a + v * Math.tan(b);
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
  };
  return {
    u0: range[0]!,
    v0: range[1]!,
    u1: range[2]!,
    v1: range[3]!,
    point,
  };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
}

/** An exact rational quadratic NURBS for an elliptic arc over [t0, t1] radians (a circle when rx = ry). */
function ellipseArc(
  center: Vec3,
  x: Vec3,
  y: Vec3,
  rx: number,
  ry: number,
  t0: number,
  t1: number,
): NurbsCurve {
  const pieces = Math.max(1, Math.ceil((t1 - t0) / (Math.PI / 2) - 1e-9));
  const step = (t1 - t0) / pieces;
  const w = Math.cos(step / 2);
  const at = (t: number, scale: number): number[] => {
    const c = (rx * Math.cos(t)) / scale;
    const s = (ry * Math.sin(t)) / scale;
    return [0, 1, 2].map((k) => center[k]! * 1 + c * x[k]! + s * y[k]!);
  };
  // The middle control point is the arc's tangent intersection: the point at
  // the middle angle, pushed out by 1 / cos(step / 2), about the center.
  const middle = (t: number): number[] => {
    const c = (rx * Math.cos(t)) / w;
    const s = (ry * Math.sin(t)) / w;
    return [0, 1, 2].map((k) => center[k]! + c * x[k]! + s * y[k]!);
  };
  const points: number[] = [...at(t0, 1)];
  const weights: number[] = [1];
  const knots: number[] = [t0, t0, t0];
  for (let i = 0; i < pieces; i++) {
    const a = t0 + i * step;
    points.push(...middle(a + step / 2), ...at(a + step, 1));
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

/** A 3D curve to project: a point at t over [t0, t1]. */
interface CurveEval {
  point(t: number): Vec3;
  readonly t0: number;
  readonly t1: number;
}

function curveEval(c: NurbsCurve): CurveEval {
  const n = new Float64Array(c.degree + 1);
  const t0 = c.knots[c.degree]!;
  const t1 = c.knots[c.count]!;
  return {
    t0,
    t1,
    point(t) {
      const s = findSpan(c.count, c.degree, t, c.knots);
      basis(s, t, c.degree, c.knots, n);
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

/** The closest point's (u, v) on the surface to p, by Gauss–Newton from a seed, kept in the box. */
function closest(
  surface: SurfaceEval,
  p: Vec3,
  seed: [number, number],
): [number, number] {
  const { u0, u1, v0, v1 } = surface;
  const hu = (u1 - u0) * 1e-7;
  const hv = (v1 - v0) * 1e-7;
  let [u, v] = seed;
  for (let step = 0; step < NEWTON_STEPS; step++) {
    const s = surface.point(u, v);
    const ua = Math.max(u0, u - hu);
    const ub = Math.min(u1, u + hu);
    const va = Math.max(v0, v - hv);
    const vb = Math.min(v1, v + hv);
    const su = surface.point(ub, v);
    const sa = surface.point(ua, v);
    const sv = surface.point(u, vb);
    const sb = surface.point(u, va);
    const du = [0, 1, 2].map((k) => (su[k]! - sa[k]!) / (ub - ua));
    const dv = [0, 1, 2].map((k) => (sv[k]! - sb[k]!) / (vb - va));
    const r = [p[0] - s[0], p[1] - s[1], p[2] - s[2]];
    const a = du[0]! ** 2 + du[1]! ** 2 + du[2]! ** 2;
    const b = du[0]! * dv[0]! + du[1]! * dv[1]! + du[2]! * dv[2]!;
    const c = dv[0]! ** 2 + dv[1]! ** 2 + dv[2]! ** 2;
    const ru = du[0]! * r[0]! + du[1]! * r[1]! + du[2]! * r[2]!;
    const rv = dv[0]! * r[0]! + dv[1]! * r[1]! + dv[2]! * r[2]!;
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
    if (moved < 1e-14) {
      break;
    }
  }
  return [u, v];
}

/** Grid seeds tried for a use's first closest point. */
const SEEDS_TRIED = 4;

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
  const { u0, u1, v0, v1 } = surface;
  const hu = (u1 - u0) * 1e-7;
  const hv = (v1 - v0) * 1e-7;
  const ua = Math.max(u0, q[0] - hu);
  const ub = Math.min(u1, q[0] + hu);
  const va = Math.max(v0, q[1] - hv);
  const vb = Math.min(v1, q[1] + hv);
  const su = surface.point(ub, q[1]);
  const sa = surface.point(ua, q[1]);
  const sv = surface.point(q[0], vb);
  const sb = surface.point(q[0], va);
  const du = [0, 1, 2].map((k) => (su[k]! - sa[k]!) / (ub - ua));
  const dv = [0, 1, 2].map((k) => (sv[k]! - sb[k]!) / (vb - va));
  const a = du[0]! ** 2 + du[1]! ** 2 + du[2]! ** 2;
  const b = du[0]! * dv[0]! + du[1]! * dv[1]! + du[2]! * dv[2]!;
  const c = dv[0]! ** 2 + dv[1]! ** 2 + dv[2]! ** 2;
  const det = a * c - b * b;
  if (!(Math.abs(det) > 1e-12 * a * c)) {
    return undefined;
  }
  const ru = du[0]! * d[0] + du[1]! * d[1] + du[2]! * d[2];
  const rv = dv[0]! * d[0] + dv[1]! * d[1] + dv[2]! * d[2];
  return [(c * ru - b * rv) / det, (a * rv - b * ru) / det];
}

/**
 * The edge's curve projected onto the surface, as cubic Hermite pieces in
 * (u, v): each piece through the closest points at its ends, with the (u, v)
 * velocities that follow the curve there (one-sided, inside the piece), so
 * pieces may break at the curve's own knots. A piece is halved until the
 * surface's image of it is within `tolerance` of the curve at seven points.
 * Closest points follow the curve outward from its middle, so a curve stays
 * on one side of a seam.
 */
function project(
  surface: SurfaceEval,
  curve: CurveEval,
  breaks: readonly number[],
  tolerance: number,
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
  const at: [number, number][] = new Array(nodes.length);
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
      pieces + (nodes.length - 1) < PROJECT_POINTS
    ) {
      const m = (a + b) / 2;
      const qm = closest(surface, curve.point(m), bezier(p, 0.5));
      piece(a, m, qa, qm, depth + 1);
      piece(m, b, qm, qb, depth + 1);
      return;
    }
    error = Math.max(error, worst);
    pieces++;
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
    if (distance(a, b) > tolerance) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------- the reader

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

/**
 * The stage's meters per unit: the root layer's `metersPerUnit`, or USD's
 * default, 0.01 (centimeters), when the layer doesn't say.
 */
export function stageMetersPerUnit(stage: Stage): number {
  const v = stage
    .layer(stage.root)
    ?.specs.get("/")
    ?.fields.get("metersPerUnit");
  return typeof v === "number" && v > 0 && Number.isFinite(v) ? v : 0.01;
}

/** Every BrepArray prim under `root`, depth first. */
export function brepArrayPrims(root: Prim): Prim[] {
  const out: Prim[] = [];
  const walk = (p: Prim) => {
    if (p.typeName === "BrepArray") {
      out.push(p);
    }
    p.children.forEach(walk);
  };
  walk(root);
  return out;
}

/** Reads one BrepArray prim into render forms, one per b-rep it packs. */
export function readBrepArray(
  prim: Prim,
  options?: { version?: number; metersPerUnit?: number },
): UsdBrepResult {
  const result: UsdBrepResult = {
    prim: prim.path,
    forms: [],
    refused: [],
    projectionError: 0,
    offSurface: 0,
    projectedUses: 0,
    poles: 0,
  };
  let all: ReturnType<typeof readTables>;
  try {
    all = readTables(new Props(prim), options?.metersPerUnit ?? 1);
  } catch (error) {
    if (error instanceof Refusal) {
      result.refused.push({ brep: -1, reason: error.message });
      return result;
    }
    throw error;
  }
  for (let b = 0; b < all.breps; b++) {
    try {
      const made = buildOne(all, b, options);
      result.forms.push(made.form);
      (result as { projectionError: number }).projectionError = Math.max(
        result.projectionError,
        made.projectionError,
      );
      (result as { offSurface: number }).offSurface = Math.max(
        result.offSurface,
        made.offSurface,
      );
      (result as { projectedUses: number }).projectedUses += made.projected;
      (result as { poles: number }).poles += made.poles;
    } catch (error) {
      // A refusal, or a NURBS the engine's own checks turn down (knots that
      // decrease, a weight that isn't positive): either way, this b-rep only.
      if (error instanceof Error) {
        result.refused.push({ brep: b, reason: error.message });
        continue;
      }
      throw error;
    }
  }
  return result;
}

/** The prim's arrays, checked against the schema's count rules. */
function readTables(p: Props, scale: number) {
  need(
    scale > 0 && Number.isFinite(scale),
    "metersPerUnit: not a positive number",
  );
  const tolerance = Array.from(
    p.numbers("brep:intersectTol3d"),
    (x) => x * scale,
  );
  const regionCount = uints(p.numbers("brep:regionCount"), "brep:regionCount");
  const breps = regionCount.length;
  need(tolerance.length === breps, "brep:intersectTol3d: not one per b-rep");
  const shellCount = uints(p.numbers("region:shellCount"), "region:shellCount");
  const regionType = p.tokens("region:type");
  need(
    shellCount.length === sum(regionCount),
    "region:shellCount: not one per region",
  );
  need(
    regionType.length === shellCount.length,
    "region:type: not one per region",
  );
  const faceuseCount = uints(
    p.numbers("shell:faceuseCount"),
    "shell:faceuseCount",
  );
  const wireCount = uints(
    p.numbers("shell:wireEdgeCount"),
    "shell:wireEdgeCount",
  );
  need(
    faceuseCount.length === sum(shellCount),
    "shell:faceuseCount: not one per shell",
  );
  need(
    wireCount.length === faceuseCount.length,
    "shell:wireEdgeCount: not one per shell",
  );
  need(sum(wireCount) === 0, "wire edges: not read (nothing to draw)");
  const faceuseFace = uints(
    p.numbers("faceuse:faceIndex"),
    "faceuse:faceIndex",
  );
  const faceuseSame = p
    .tokens("faceuse:orientationType")
    .map((t) => t === "same");
  need(
    faceuseFace.length === sum(faceuseCount),
    "faceuse:faceIndex: not one per faceuse",
  );
  need(
    faceuseSame.length === faceuseFace.length,
    "faceuse:orientationType: not one per faceuse",
  );
  const surfaceType = p.tokens("face:surfaceType");
  const faces = surfaceType.length;
  need(faceuseFace.length === 2 * faces, "faceuses: not two per face");
  const loopCount = uints(p.numbers("face:loopCount"), "face:loopCount");
  const faceRange = Array.from(p.numbers("face:range"));
  need(loopCount.length === faces, "face:loopCount: not one per face");
  need(faceRange.length === 4 * faces, "face:range: not two (u, v) per face");
  const edgeuseCount = uints(
    p.numbers("loop:edgeuseCount"),
    "loop:edgeuseCount",
  );
  need(
    edgeuseCount.length === sum(loopCount),
    "loop:edgeuseCount: not one per loop",
  );
  need(!edgeuseCount.includes(0), "vertex loops: not read");
  const edgeuseEdge = uints(
    p.numbers("edgeuse:edgeIndex"),
    "edgeuse:edgeIndex",
  );
  const edgeuseSame = p
    .tokens("edgeuse:orientationType")
    .map((t) => t === "same");
  need(
    edgeuseEdge.length === sum(edgeuseCount),
    "edgeuse:edgeIndex: not one per edgeuse",
  );
  need(
    edgeuseSame.length === edgeuseEdge.length,
    "edgeuse:orientationType: not one per edgeuse",
  );
  const curveType = p.tokens("edge:curveType");
  const edges = curveType.length;
  const edgeRange = Array.from(p.numbers("edge:range"));
  const edgeVertices = uints(
    p.numbers("edge:vertexIndices"),
    "edge:vertexIndices",
  );
  need(edgeRange.length === 2 * edges, "edge:range: not two per edge");
  need(
    edgeVertices.length === 2 * edges,
    "edge:vertexIndices: not two per edge",
  );
  const positions = Array.from(
    p.numbers("brep:vertexPoint:point:position"),
    (x) => x * scale,
  );
  const vertices = positions.length / 3;
  need(Number.isInteger(vertices), "vertex positions: not three per vertex");
  for (const i of [...faceuseFace]) {
    need(i < faces, "faceuse:faceIndex: out of range");
  }
  for (const e of edgeuseEdge) {
    need(e < edges, "edgeuse:edgeIndex: out of range");
  }
  for (const v of edgeVertices) {
    need(v < vertices, "edge:vertexIndices: out of range");
  }
  // UV trim curves, when the file has them (packed in edgeuse order).
  const uvApplied = p.numbers("brep:curveUv:nurb:order", false).length > 0;
  return {
    p,
    scale,
    breps,
    tolerance,
    regionCount,
    shellCount,
    regionVoid: regionType.map((t) => t === "voidRegion"),
    faceuseCount,
    faceuseFace,
    faceuseSame,
    surfaceType,
    surfaceOccurrence: occurrences(surfaceType),
    loopCount,
    faceRange,
    edgeuseCount,
    edgeuseEdge,
    edgeuseSame,
    curveType,
    curveOccurrence: occurrences(curveType),
    edgeRange,
    edgeVertices,
    positions,
    uvApplied,
  };
}

type Tables = ReturnType<typeof readTables>;

/** One NURBS from the packed geometry: the k-th of its API's occurrences. */
function nurbsSurfaceAt(p: Props, k: number, scale: number): NurbsSurface {
  const P = "brep:surface:nurb:";
  const uCount = uints(p.numbers(`${P}uVertexCount`), "uVertexCount");
  const vCount = uints(p.numbers(`${P}vVertexCount`), "vVertexCount");
  const uOrder = uints(p.numbers(`${P}uOrder`), "uOrder");
  const vOrder = uints(p.numbers(`${P}vOrder`), "vOrder");
  const knotsU = p.numbers(`${P}uKnots`);
  const knotsV = p.numbers(`${P}vKnots`);
  const cvs = p.numbers(`${P}controlVertices`);
  const weights = p.numbers(`${P}weights`);
  need(k < uCount.length, "NURBS surfaces: fewer than the faces name");
  const n = uCount.map((u, i) => u * vCount[i]!);
  const at = prefix(n)[k]!;
  const ku = prefix(uCount.map((c, i) => c + uOrder[i]!))[k]!;
  const kv = prefix(vCount.map((c, i) => c + vOrder[i]!))[k]!;
  const cu = uCount[k]!;
  const cv = vCount[k]!;
  need(uOrder[k]! >= 2 && vOrder[k]! >= 2, "NURBS surface: order below 2");
  need(
    (at + n[k]!) * 3 <= cvs.length,
    "NURBS surface: control vertices run out",
  );
  need(at + n[k]! <= weights.length, "NURBS surface: weights run out");
  need(ku + cu + uOrder[k]! <= knotsU.length, "NURBS surface: u knots run out");
  need(kv + cv + vOrder[k]! <= knotsV.length, "NURBS surface: v knots run out");
  // The schema's control vertices are row-major with U as rows: (iu, iv) at
  // iu·vCount + iv. The form's NURBS run u fastest: (iu, iv) at iv·uCount + iu.
  const points = new Float64Array(cu * cv * 3);
  const w = new Float64Array(cu * cv);
  for (let iu = 0; iu < cu; iu++) {
    for (let iv = 0; iv < cv; iv++) {
      const from = at + iu * cv + iv;
      const to = iv * cu + iu;
      points[to * 3] = cvs[from * 3]! * scale;
      points[to * 3 + 1] = cvs[from * 3 + 1]! * scale;
      points[to * 3 + 2] = cvs[from * 3 + 2]! * scale;
      w[to] = weights[from]!;
    }
  }
  return {
    degreeU: uOrder[k]! - 1,
    degreeV: vOrder[k]! - 1,
    countU: cu,
    countV: cv,
    knotsU: Float64Array.from(
      Array.prototype.slice.call(knotsU, ku, ku + cu + uOrder[k]!) as number[],
    ),
    knotsV: Float64Array.from(
      Array.prototype.slice.call(knotsV, kv, kv + cv + vOrder[k]!) as number[],
    ),
    points,
    weights: w,
  };
}

function vec(a: ArrayLike<number>, i: number): Vec3 {
  return [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
}

function analyticAt(
  p: Props,
  type: string,
  k: number,
  scale: number,
): Analytic {
  const name = (
    {
      BrepSurfacePlaneAPI: "plane",
      BrepSurfaceCylinderAPI: "cylinder",
      BrepSurfaceConeAPI: "cone",
      BrepSurfaceSphereAPI: "sphere",
      BrepSurfaceTorusAPI: "torus",
    } as const
  )[type];
  need(name !== undefined, "face:surfaceType: not a surface the schema names");
  const P = `brep:surface:${name!}:`;
  const originName = name === "sphere" ? "center" : "origin";
  const origin = vec(p.numbers(P + originName), k).map(
    (x) => x * scale,
  ) as Vec3;
  const z = vec(p.numbers(`${P}axis`), k);
  const x = vec(p.numbers(`${P}refDirection`), k);
  const y = cross(z, x);
  let a = 0;
  let b = 0;
  if (name === "cylinder" || name === "sphere") {
    a = p.numbers(`${P}radius`)[k]! * scale;
  } else if (name === "cone") {
    a = p.numbers(`${P}radius`)[k]! * scale;
    b = p.numbers(`${P}semiAngle`)[k]!;
  } else if (name === "torus") {
    a = p.numbers(`${P}majorRadius`)[k]! * scale;
    b = p.numbers(`${P}minorRadius`)[k]! * scale;
  }
  need(
    [...origin, ...x, ...y, ...z, a, b].every(Number.isFinite),
    `${name!} surface: not finite`,
  );
  return { kind: name!, origin, x, y, z, a, b };
}

function edgeAt(p: Props, t: Tables, e: number): EdgeGeometry {
  const type = t.curveType[e]!;
  const k = t.curveOccurrence[e]!;
  const r0 = t.edgeRange[e * 2]!;
  const r1 = t.edgeRange[e * 2 + 1]!;
  need(r1 > r0, "edge:range: empty");
  if (type === "BrepCurve3dNurbAPI") {
    const P = "brep:edge3dNurb:curve3d:nurb:";
    const counts = uints(p.numbers(`${P}vertexCount`), "vertexCount");
    const orders = uints(p.numbers(`${P}order`), "order");
    const knots = p.numbers(`${P}knots`);
    const cvs = p.numbers(`${P}controlVertices`);
    const weights = p.numbers(`${P}weights`);
    need(k < counts.length, "NURBS edges: fewer than the edges name");
    const at = prefix(counts)[k]!;
    const kat = prefix(counts.map((c, i) => c + orders[i]!))[k]!;
    const n = counts[k]!;
    const order = orders[k]!;
    need(order >= 2 && order <= 4, "NURBS edge: order not 2 to 4");
    need(
      (at + n) * 3 <= cvs.length && at + n <= weights.length,
      "NURBS edge: points run out",
    );
    need(kat + n + order <= knots.length, "NURBS edge: knots run out");
    const full: NurbsCurve = {
      degree: order - 1,
      dimension: 3,
      count: n,
      knots: Float64Array.from(
        Array.prototype.slice.call(knots, kat, kat + n + order) as number[],
      ),
      points: Float64Array.from(
        Array.prototype.slice.call(cvs, at * 3, (at + n) * 3) as number[],
        (x) => x * t.scale,
      ),
      weights: Float64Array.from(
        Array.prototype.slice.call(weights, at, at + n) as number[],
      ),
    };
    const curve = trimNurbsCurve(full, r0, r1);
    return { curve, eval: curveEval(curve), breaks: knotBreaks(curve) };
  }
  if (type === "BrepCurve3dLineAPI") {
    const P = "brep:edge3dLine:curve3d:line:";
    // Unit speed in file units: the parameter scales with the units.
    const o = vec(p.numbers(`${P}origin`), k).map((x) => x * t.scale);
    const d = vec(p.numbers(`${P}direction`), k);
    const s0 = r0 * t.scale;
    const s1 = r1 * t.scale;
    return {
      eval: {
        t0: s0,
        t1: s1,
        point: (u) => [o[0]! + u * d[0], o[1]! + u * d[1], o[2]! + u * d[2]],
      },
      breaks: [s0, s1],
    };
  }
  if (type === "BrepCurve3dCircleAPI" || type === "BrepCurve3dEllipseAPI") {
    const circle = type === "BrepCurve3dCircleAPI";
    const P = circle
      ? "brep:edge3dCircle:curve3d:circle:"
      : "brep:edge3dEllipse:curve3d:ellipse:";
    const c = vec(p.numbers(`${P}center`), k).map((x) => x * t.scale) as Vec3;
    const z = vec(p.numbers(`${P}axis`), k);
    const x = vec(p.numbers(`${P}refDirection`), k);
    const rx =
      (circle ? p.numbers(`${P}radius`)[k]! : p.numbers(`${P}xRadius`)[k]!) *
      t.scale;
    const ry = circle ? rx : p.numbers(`${P}yRadius`)[k]! * t.scale;
    need(rx > 0 && ry > 0, "circle or ellipse: radius not positive");
    const curve = ellipseArc(c, x, cross(z, x), rx, ry, r0, r1);
    return { curve, eval: curveEval(curve), breaks: knotBreaks(curve) };
  }
  throw new Refusal("edge:curveType: not a curve the schema names");
}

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

/** The k-th edgeuse's UV trim curve (packed in edgeuse order), in the use's direction. */
function uvCurveAt(p: Props, k: number): NurbsCurve {
  const P = "brep:curveUv:nurb:";
  const counts = uints(p.numbers(`${P}vertexCount`), "curveUv vertexCount");
  const orders = uints(p.numbers(`${P}order`), "curveUv order");
  const knots = p.numbers(`${P}knots`);
  const cvs = p.numbers(`${P}controlVertices`);
  const weights = p.numbers(`${P}weights`);
  need(
    k < counts.length && counts.length === orders.length,
    "UV curves: not one per edgeuse",
  );
  const at = prefix(counts)[k]!;
  const kat = prefix(counts.map((c, i) => c + orders[i]!))[k]!;
  const n = counts[k]!;
  const order = orders[k]!;
  need(order >= 2 && order <= 4, "UV curve: order not 2 to 4");
  need(
    (at + n) * 2 <= cvs.length && at + n <= weights.length,
    "UV curve: points run out",
  );
  need(kat + n + order <= knots.length, "UV curve: knots run out");
  return {
    degree: order - 1,
    dimension: 2,
    count: n,
    knots: Float64Array.from(
      Array.prototype.slice.call(knots, kat, kat + n + order) as number[],
    ),
    points: Float64Array.from(
      Array.prototype.slice.call(cvs, at * 2, (at + n) * 2) as number[],
    ),
    weights: Float64Array.from(
      Array.prototype.slice.call(weights, at, at + n) as number[],
    ),
  };
}

/** A curve's point at its start or end. */
function curveEnd(c: NurbsCurve, end: boolean): [number, number] {
  const i = end ? c.count - 1 : 0;
  // Clamped: the curve starts and ends at its first and last control points.
  return [c.points[i * 2]!, c.points[i * 2 + 1]!];
}

function buildOne(
  t: Tables,
  b: number,
  options?: { version?: number },
): {
  form: BrepForm;
  projectionError: number;
  offSurface: number;
  projected: number;
  poles: number;
} {
  const p = t.p;
  const tolerance = t.tolerance[b]!;
  need(tolerance > 0, "brep:intersectTol3d: not positive");
  // This b-rep's regions, shells and faceuses, by prefix sums.
  const regionAt = prefix(t.regionCount);
  const shellAt = prefix(t.shellCount);
  const faceuseAt = prefix(t.faceuseCount);
  const regions = [regionAt[b]!, regionAt[b + 1]!];
  const shells = [shellAt[regions[0]!]!, shellAt[regions[1]!]!];
  const faceuses = [faceuseAt[shells[0]!]!, faceuseAt[shells[1]!]!];
  // The region each faceuse's shell belongs to.
  const faceuseVoid: boolean[] = [];
  for (let r = regions[0]!; r < regions[1]!; r++) {
    for (let s = shellAt[r]!; s < shellAt[r + 1]!; s++) {
      for (let f = faceuseAt[s]!; f < faceuseAt[s + 1]!; f++) {
        faceuseVoid[f] = t.regionVoid[r]!;
      }
    }
  }
  // Faces this b-rep's faceuses name; each face's outward side.
  const faceOutwardSame = new Map<number, boolean | undefined>();
  for (let f = faceuses[0]!; f < faceuses[1]!; f++) {
    const face = t.faceuseFace[f]!;
    if (faceuseVoid[f]) {
      faceOutwardSame.set(face, t.faceuseSame[f]!);
    } else if (!faceOutwardSame.has(face)) {
      faceOutwardSame.set(face, undefined);
    }
  }
  const faceList = [...faceOutwardSame.keys()].sort((x, y) => x - y);
  need(faceList.length > 0, "a b-rep with no faces");
  const loopAt = prefix(t.loopCount);
  const useAt = prefix(t.edgeuseCount);

  const builder = new BrepBuilder({ version: options?.version });
  const vertexIndex = new Map<number, number>();
  const vertexOf = (v: number): number => {
    let i = vertexIndex.get(v);
    if (i === undefined) {
      i = builder.vertex(vec(t.positions, v), { tolerance });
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

  // Surfaces, then every use's pcurve projected (edges are added after, with
  // their tolerance raised by the projection's error).
  const surfaceOf = new Map<number, number>();
  for (const face of faceList) {
    const type = t.surfaceType[face]!;
    const k = t.surfaceOccurrence[face]!;
    const range = t.faceRange.slice(face * 4, face * 4 + 4);
    let surface: SurfaceEval;
    if (type === "BrepSurfaceNurbAPI") {
      const s = nurbsSurfaceAt(p, k, t.scale);
      surface = nurbsEval(s);
      surfaceOf.set(face, builder.nurbsSurface(s));
    } else {
      const a = analyticAt(p, type, k, t.scale);
      // Linear parameters are lengths and scale with the units; angles don't.
      const linearU = a.kind === "plane";
      const linearV =
        a.kind === "plane" || a.kind === "cylinder" || a.kind === "cone";
      const scaled = [
        range[0]! * (linearU ? t.scale : 1),
        range[1]! * (linearV ? t.scale : 1),
        range[2]! * (linearU ? t.scale : 1),
        range[3]! * (linearV ? t.scale : 1),
      ];
      surface = analyticEval(a, scaled);
      const index = {
        plane: () => builder.plane(a.origin, a.x, a.y),
        cylinder: () => builder.cylinder(a.origin, a.x, a.y, a.a),
        cone: () => builder.cone(a.origin, a.x, a.y, a.a, a.b),
        sphere: () => builder.sphere(a.origin, a.x, a.y, a.a),
        torus: () => builder.torus(a.origin, a.x, a.y, a.a, a.b),
      }[a.kind]();
      surfaceOf.set(face, index);
    }
    const closedU = closedIn(surface, 0, tolerance);
    const closedV = closedIn(surface, 1, tolerance);
    surface.closedU = closedU;
    surface.closedV = closedV;
    const loops: PlannedUse[][] = [];
    for (let l = loopAt[face]!; l < loopAt[face + 1]!; l++) {
      const loop: PlannedUse[] = [];
      for (let u = useAt[l]!; u < useAt[l + 1]!; u++) {
        const e = t.edgeuseEdge[u]!;
        let g = geometry.get(e);
        if (!g) {
          g = edgeAt(p, t, e);
          geometry.set(e, g);
        }
        if (t.uvApplied) {
          const file = uvCurveAt(p, u);
          loop.push({
            edge: e,
            reversed: !t.edgeuseSame[u]!,
            uv: [curveEnd(file, false), curveEnd(file, true)],
            ts: [],
            file,
          });
          continue;
        }
        const made = project(surface, g.eval, g.breaks, tolerance);
        need(
          Number.isFinite(made.error) && Number.isFinite(made.offSurface),
          `projecting an edge onto face ${face} failed (a pole on its path)`,
        );
        projected++;
        worst = Math.max(worst, made.error);
        offSurface = Math.max(offSurface, made.offSurface);
        // The edge's tolerance covers both: its pcurves' image may be this far from it.
        edgeError.set(
          e,
          Math.max(edgeError.get(e) ?? 0, made.error + made.offSurface),
        );
        const reversed = !t.edgeuseSame[u]!;
        if (reversed) {
          // Run backwards over the same range: t becomes t0 + t1 − t.
          const ends = made.ts[0]! + made.ts[made.ts.length - 1]!;
          made.ts = made.ts.map((x) => ends - x).reverse();
          made.uv.reverse();
        }
        loop.push({ edge: e, reversed, uv: made.uv, ts: made.ts });
      }
      fixSeams(loop, surface, closedU, closedV);
      loops.push(loop);
    }
    plans.push({ face, surface, loops });
  }

  // Edges, with the projection's error added to their tolerance.
  const edgeIndex = new Map<number, number>();
  for (const [e, g] of geometry) {
    const start = vertexOf(t.edgeVertices[e * 2]!);
    const end = vertexOf(t.edgeVertices[e * 2 + 1]!);
    edgeIndex.set(
      e,
      builder.edge(start, end, {
        ...(g.curve ? { curve: g.curve } : {}),
        tolerance: tolerance + (edgeError.get(e) ?? 0),
      }),
    );
  }

  for (const plan of plans) {
    const faceLoops: BrepUse[][] = [];
    for (const loop of plan.loops) {
      // Where one use ends and the next starts: within the tolerance in
      // space, the two pcurve ends are joined at their middle in (u, v); a
      // gap in (u, v) whose whole span maps to one point is a pole, closed
      // by a zero-length edge, as the SMLib reader's poles are.
      const poleAfter: boolean[] = [];
      const s = plan.surface;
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
          `a loop doesn't close: face ${plan.face}, after use ${i}, its ends are ${apart.toExponential(2)} m apart in space`,
        );
        const middle: [number, number] = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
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
      for (let i = 0; i < loop.length; i++) {
        const use = loop[i]!;
        uses.push({
          edge: edgeIndex.get(use.edge)!,
          reversed: use.reversed,
          pcurve: use.file ?? cubicPcurve(use.uv, use.ts),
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
      faceLoops.push(windLoop(uses, faceLoops.length === 0));
    }
    const outwardSame = faceOutwardSame.get(plan.face);
    builder.face(surfaceOf.get(plan.face)!, faceLoops, {
      reversed: outwardSame === false,
    });
  }
  return {
    form: builder.build(),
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
function fixSeams(
  loop: PlannedUse[],
  surface: SurfaceEval,
  closedU: boolean,
  closedV: boolean,
): void {
  for (const [axis, closed, lo, hi] of [
    [0, closedU, surface.u0, surface.u1],
    [1, closedV, surface.v0, surface.v1],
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
    loop.forEach((use, i) => {
      if (!seam[i]) {
        return;
      }
      const n = loop.length;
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
  knots[0] = 0;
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
