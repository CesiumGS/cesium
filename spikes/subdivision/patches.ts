// CS-577: what both routes' patches share. Evaluation at a coarse face's
// (u, v), the samples the accuracy comparison uses, the exact limit
// positions at the cage's vertices, and the b-rep render form the GPU's
// patch path draws (one face per patch, its rect the patch's whole domain).

import {
  BrepBuilder,
  type BrepForm,
} from "../../packages/core/src/brep/index.ts";
import type { BezierPatches } from "./catmark.ts";
import type { ControlMesh } from "./models.ts";

/** Points at coarse faces' parameters: face, then (u, v). */
export interface Samples {
  readonly faces: Int32Array;
  /** 2 per sample. */
  readonly uv: Float64Array;
  /** Per sample, 1 at a cage vertex (a face's corner), where the limit position is known exactly. */
  readonly corner: Uint8Array;
}

/** Per coarse face: its patches, deepest last. */
export function patchIndex(
  patches: BezierPatches,
  faceCount: number,
): Int32Array[] {
  const lists: number[][] = Array.from({ length: faceCount }, () => []);
  for (let p = 0; p < patches.count; p++) {
    lists[patches.params[p * 4]!]!.push(p);
  }
  return lists.map((l) => Int32Array.from(l));
}

const bernstein = (t: number, out: number[], dOut: number[]) => {
  const s = 1 - t;
  out[0] = s * s * s;
  out[1] = 3 * t * s * s;
  out[2] = 3 * t * t * s;
  out[3] = t * t * t;
  dOut[0] = -3 * s * s;
  dOut[1] = 3 * s * s - 6 * t * s;
  dOut[2] = 6 * t * s - 3 * t * t;
  dOut[3] = 3 * t * t;
};

/**
 * The point and first derivatives (per unit of the coarse face's u and v) at
 * each sample, 9 per sample (P, Pu, Pv), into `out`. Returns the samples no
 * patch covers (0 when the patches tile every face).
 */
export function evaluatePatches(
  patches: BezierPatches,
  index: readonly Int32Array[],
  samples: Samples,
  out: Float64Array,
): number {
  const bu = [0, 0, 0, 0];
  const du = [0, 0, 0, 0];
  const bv = [0, 0, 0, 0];
  const dv = [0, 0, 0, 0];
  let missed = 0;
  const count = samples.faces.length;
  for (let k = 0; k < count; k++) {
    const u = samples.uv[k * 2]!;
    const v = samples.uv[k * 2 + 1]!;
    let found = -1;
    let s = 0;
    let t = 0;
    let scale = 1;
    for (const p of index[samples.faces[k]!]!) {
      const n = 2 ** patches.params[p * 4 + 1]!;
      const ls = u * n - patches.params[p * 4 + 2]!;
      const lt = v * n - patches.params[p * 4 + 3]!;
      if (ls >= 0 && ls <= 1 && lt >= 0 && lt <= 1) {
        found = p;
        s = ls;
        t = lt;
        scale = n;
        break;
      }
    }
    const o = k * 9;
    if (found < 0) {
      out.fill(0, o, o + 9);
      missed++;
      continue;
    }
    bernstein(s, bu, du);
    bernstein(t, bv, dv);
    const net = found * 48;
    for (let d = 0; d < 3; d++) {
      let p = 0;
      let pu = 0;
      let pv = 0;
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < 4; i++) {
          const c = patches.points[net + (j * 4 + i) * 3 + d]!;
          p += bu[i]! * bv[j]! * c;
          pu += du[i]! * bv[j]! * c;
          pv += bu[i]! * dv[j]! * c;
        }
      }
      out[o + d] = p;
      out[o + 3 + d] = pu * scale;
      out[o + 6 + d] = pv * scale;
    }
  }
  return missed;
}

/**
 * Samples on every face: a regular `grid × grid` (cell centers), each
 * corner (where the limit position is exact), and points approaching each
 * corner, 2⁻¹ to 2⁻¹² of the face along the diagonal and along each edge,
 * where end caps lie.
 */
export function makeSamples(faceCount: number, grid = 6): Samples {
  const uv: number[] = [];
  const faces: number[] = [];
  const corner: number[] = [];
  const add = (face: number, u: number, v: number, isCorner = 0) => {
    faces.push(face);
    uv.push(u, v);
    corner.push(isCorner);
  };
  for (let face = 0; face < faceCount; face++) {
    for (let j = 0; j < grid; j++) {
      for (let i = 0; i < grid; i++) {
        add(face, (i + 0.5) / grid, (j + 0.5) / grid);
      }
    }
    for (const [cu, cv] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      add(face, cu, cv, 1);
      for (let k = 1; k <= 12; k++) {
        const a = 2 ** -k;
        const u = cu === 0 ? a : 1 - a;
        const v = cv === 0 ? a : 1 - a;
        add(face, u, v);
        add(face, u, cv === 0 ? 0.3 * a : 1 - 0.3 * a);
        add(face, cu === 0 ? 0.3 * a : 1 - 0.3 * a, v);
      }
    }
  }
  return {
    faces: Int32Array.from(faces),
    uv: Float64Array.from(uv),
    corner: Uint8Array.from(corner),
  };
}

/**
 * The exact limit position at each face corner of the cage (Catmull-Clark's
 * limit masks: inside (n² v + 4 Σ e + Σ f) / (n (n + 5)); on a boundary
 * (e₀ + 4 v + e₁) / 6; a corner stays put), 3 per face corner, in face
 * order.
 */
export function cageLimits(mesh: ControlMesh): Float64Array {
  const { positions: p, indices } = mesh;
  const vertexCount = p.length / 3;
  // Per vertex, its faces' corners (face * 4 + i).
  const around: number[][] = Array.from({ length: vertexCount }, () => []);
  for (let h = 0; h < indices.length; h++) {
    around[indices[h]!]!.push(h);
  }
  const edgeUse = new Map<string, number>();
  for (let h = 0; h < indices.length; h++) {
    const a = indices[h]!;
    const b = indices[(h & ~3) | ((h + 1) & 3)]!;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
  }
  const limit = new Float64Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) {
    const corners = around[v]!;
    const n = corners.length;
    const neighbors = new Map<number, number>();
    const diagonals: number[] = [];
    for (const h of corners) {
      const base = h & ~3;
      const nextV = indices[base | ((h + 1) & 3)]!;
      const prevV = indices[base | ((h + 3) & 3)]!;
      diagonals.push(indices[base | ((h + 2) & 3)]!);
      neighbors.set(nextV, (neighbors.get(nextV) ?? 0) + 1);
      neighbors.set(prevV, (neighbors.get(prevV) ?? 0) + 1);
    }
    const boundaryNeighbors = [...neighbors.keys()].filter((w) => {
      const key = v < w ? `${v},${w}` : `${w},${v}`;
      return edgeUse.get(key) === 1;
    });
    for (let d = 0; d < 3; d++) {
      const x = p[v * 3 + d]!;
      if (boundaryNeighbors.length === 0) {
        let s = n * n * x;
        for (const w of neighbors.keys()) {
          s += 4 * p[w * 3 + d]!;
        }
        for (const w of diagonals) {
          s += p[w * 3 + d]!;
        }
        limit[v * 3 + d] = s / (n * (n + 5));
      } else if (n === 1) {
        limit[v * 3 + d] = x;
      } else {
        const [a, b] = boundaryNeighbors;
        limit[v * 3 + d] = (p[a! * 3 + d]! + 4 * x + p[b! * 3 + d]!) / 6;
      }
    }
  }
  return limit;
}

/** Distances between two evaluations, m, and angles between their normals, radians. */
export interface Agreement {
  readonly samples: number;
  readonly maxDistance: number;
  readonly rmsDistance: number;
  readonly maxAngle: number;
  /** The worst distance at the cage's vertices, against their exact limit positions; NaN when not given. */
  readonly maxCornerDistance: number;
}

const normalOf = (e: Float64Array, o: number) => {
  const ux = e[o + 3]!;
  const uy = e[o + 4]!;
  const uz = e[o + 5]!;
  const vx = e[o + 6]!;
  const vy = e[o + 7]!;
  const vz = e[o + 8]!;
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const l = Math.hypot(n[0]!, n[1]!, n[2]!);
  return l > 0 ? n.map((x) => x / l) : [0, 0, 0];
};

/**
 * Compares an evaluation against a reference, sample by sample (both from
 * `evaluatePatches` or OpenSubdiv's `osd_evaluate`). The distance is between
 * points at the same (face, u, v), so it bounds the distance between the
 * surfaces from above. Normals at a cage vertex of valence other than 4 are
 * left out (the limit surface's derivatives in (u, v) vanish or blow up
 * there, so neither normal is meaningful).
 */
export function compare(
  test: Float64Array,
  reference: Float64Array,
  samples: Samples,
  mesh?: ControlMesh,
): Agreement {
  const count = samples.faces.length;
  let max = 0;
  let sum = 0;
  let maxAngle = 0;
  let maxCorner = Number.NaN;
  const limits = mesh ? cageLimits(mesh) : undefined;
  for (let k = 0; k < count; k++) {
    const o = k * 9;
    const d = Math.hypot(
      test[o]! - reference[o]!,
      test[o + 1]! - reference[o + 1]!,
      test[o + 2]! - reference[o + 2]!,
    );
    max = Math.max(max, d);
    sum += d * d;
    if (samples.corner[k]) {
      if (limits && mesh) {
        const u = samples.uv[k * 2]!;
        const v = samples.uv[k * 2 + 1]!;
        const i = u === 0 ? (v === 0 ? 0 : 3) : v === 0 ? 1 : 2;
        const vertex = mesh.indices[samples.faces[k]! * 4 + i]!;
        const c = Math.hypot(
          test[o]! - limits[vertex * 3]!,
          test[o + 1]! - limits[vertex * 3 + 1]!,
          test[o + 2]! - limits[vertex * 3 + 2]!,
        );
        maxCorner = Number.isNaN(maxCorner) ? c : Math.max(maxCorner, c);
      }
      continue;
    }
    const a = normalOf(test, o);
    const b = normalOf(reference, o);
    const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    maxAngle = Math.max(maxAngle, Math.acos(Math.min(1, Math.max(-1, dot))));
  }
  return {
    samples: count,
    maxDistance: max,
    rmsDistance: Math.sqrt(sum / count),
    maxAngle,
    maxCornerDistance: maxCorner,
  };
}

/** The cage's bounding box diagonal, m: the scale the distances are read against. */
export function diagonal(mesh: ControlMesh): number {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i++) {
    const d = i % 3;
    lo[d] = Math.min(lo[d]!, mesh.positions[i]!);
    hi[d] = Math.max(hi[d]!, mesh.positions[i]!);
  }
  return Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
}

const CLAMPED = Float64Array.of(0, 0, 0, 0, 1, 1, 1, 1);

/**
 * The patches as a b-rep render form: one Bézier surface and one face per
 * patch, the face's loop its whole (u, v) rect, so the GPU draws every patch
 * complete (no trim test). Edges are straight lines between the corners:
 * the form is for drawing, not for validating or querying.
 */
export function toBrepForm(patches: BezierPatches): BrepForm {
  const b = new BrepBuilder();
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const;
  const cornerSlot = [0, 3, 15, 12];
  for (let p = 0; p < patches.count; p++) {
    const points = patches.points.slice(p * 48, p * 48 + 48);
    const surface = b.nurbsSurface({
      degreeU: 3,
      degreeV: 3,
      knotsU: CLAMPED,
      knotsV: CLAMPED,
      countU: 4,
      countV: 4,
      points,
    });
    const v = cornerSlot.map((s) =>
      b.vertex(points.subarray(s * 3, s * 3 + 3)),
    );
    const e = [0, 1, 2, 3].map((i) => b.edge(v[i]!, v[(i + 1) % 4]!));
    b.face(surface, [
      e.map((edge, i) => ({
        edge,
        pcurve: [corners[i]!, corners[(i + 1) % 4]!] as const,
      })),
    ]);
  }
  return b.build();
}
