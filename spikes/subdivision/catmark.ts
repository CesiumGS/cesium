// CS-577's TypeScript route: a Catmull-Clark control mesh of quads to
// bicubic Bézier patches, the shape the GPU's patch path draws
// (packages/core/src/brep/gpuPatches.ts), with no WebAssembly.
//
// Feature-adaptive, as OpenSubdiv's Far is: a face whose four vertices are
// regular (valence 4 inside; on a boundary, two faces, or one at a corner)
// is a uniform bicubic B-spline patch, converted to Bézier exactly
// (boundaries by phantom points, 2·P − Q, which gives the boundary rules of
// USD's default "edgeAndCorner"). Any other face is subdivided, with its
// neighbors, one level at a time; its regular children become patches and
// the rest go on, to `level`. Faces still irregular there take an end cap,
// a bicubic Bézier patch that approximates the limit surface:
//   - corners at the exact limit positions, (n² v + 4 Σ eᵢ + Σ fᵢ) / (n (n + 5));
//   - edge points along the limit tangents, with Loop and Schaefer's
//     scale (ACC, 2008; the scale OpenSubdiv's Gregory end caps use too),
//     shared by the two faces on an edge, so the caps are watertight;
//   - interior points (n v + 2 (e₀ + e₁) + f₀) / (n + 5), ACC's.
// At a regular corner all three are the B-spline patch's own Bézier points,
// so a cap differs from the limit surface only toward its extraordinary
// vertex. A cap corner on a boundary is flat (its edge points a third of
// the way along the edge between limit positions); none of the spike's
// models has one. Creases, holes and non-quad faces are not supported.
//
// Each patch records its coarse face and its square of that face's (u, v):
// depth d and indices (i, j) for [i, i + 1] × [j, j + 1] / 2^d, as
// OpenSubdiv's PatchParam does, so the two routes compare point by point.

import type { ControlMesh } from "./models.ts";

/** Bézier patches over a control mesh's faces. */
export interface BezierPatches {
  readonly count: number;
  /** 48 per patch: a bicubic Bézier net's 16 points (x, y, z), u fastest. */
  readonly points: Float64Array;
  /** 4 per patch: coarse face, depth, u index, v index. */
  readonly params: Int32Array;
  /** Per patch, 1 where it is an end cap (approximate), else 0; absent when unknown. */
  readonly caps?: Uint8Array;
}

/** What a conversion did. */
export interface CatmarkStats {
  /** Levels refined below the cage. */
  readonly levels: number;
  /** Faces subdivided, over all levels (the neighbors subdivided with them included). */
  readonly facesRefined: number;
  readonly regularPatches: number;
  readonly capPatches: number;
  /** The most bytes of typed arrays alive at once during the conversion, the output included. */
  readonly peakBytes: number;
  /** Bytes of the output's arrays. */
  readonly outputBytes: number;
}

/** B-spline to Bézier, per direction: rows are Bézier points, columns B-spline points. */
const TO_BEZIER = [
  [1 / 6, 4 / 6, 1 / 6, 0],
  [0, 4 / 6, 2 / 6, 0],
  [0, 2 / 6, 4 / 6, 0],
  [0, 1 / 6, 4 / 6, 1 / 6],
] as const;

/** Loop and Schaefer's tangent scale for an interior vertex of valence n (0.5 at n = 4). */
export function tangentScale(n: number): number {
  const c = Math.cos((2 * Math.PI) / n);
  return 16 / (n * (c + 5 + Math.sqrt((c + 9) * (c + 1))));
}

/** Typed-array bytes alive, and the most at once. */
class Ledger {
  live = 0;
  peak = 0;
  hold(bytes: number): void {
    this.live += bytes;
    this.peak = Math.max(this.peak, this.live);
  }
  drop(bytes: number): void {
    this.live -= bytes;
  }
}

/** A growable Float64Array or Int32Array. */
class Grow<T extends Float64Array | Int32Array | Uint8Array> {
  length = 0;
  constructor(
    public data: T,
    private readonly ledger: Ledger,
  ) {
    ledger.hold(data.byteLength);
  }
  reserve(extra: number): void {
    if (this.length + extra <= this.data.length) {
      return;
    }
    const size = Math.max(this.data.length * 2, this.length + extra);
    const next = new (this.data.constructor as new (n: number) => T)(size);
    next.set(this.data.subarray(0, this.length));
    this.ledger.hold(next.byteLength);
    this.ledger.drop(this.data.byteLength);
    this.data = next;
  }
  /** The used part, copied to an array of its own size. */
  take(): T {
    const out = this.data.slice(0, this.length) as T;
    this.ledger.hold(out.byteLength);
    this.ledger.drop(this.data.byteLength);
    return out;
  }
}

/** One level of the refined mesh: quads, and the faces' squares of their coarse faces. */
interface Level {
  readonly positions: Float64Array;
  readonly faces: Int32Array;
  /** 3 per face: coarse face, u index, v index (at this level's depth). */
  readonly tags: Int32Array;
  /** Per half-edge (4 per face, from corner i to i + 1): 1 when it lies on the mesh's own boundary. Meaningful only for half-edges without a twin. */
  readonly onBoundary: Uint8Array;
}

/** Adjacency of a level. */
interface Topology {
  readonly twin: Int32Array;
  /** Per vertex: faces around it. */
  readonly faceCount: Int32Array;
  /** Per vertex: 1 when a half-edge at it has no twin because the level is cut there (not the mesh's boundary). */
  readonly cut: Uint8Array;
  /** Per vertex: 1 on the mesh's boundary. */
  readonly boundary: Uint8Array;
  /** Per vertex: an outgoing half-edge, the first counterclockwise for a boundary vertex. */
  readonly outgoing: Int32Array;
  readonly bytes: number;
}

const next = (h: number) => (h & ~3) | ((h + 1) & 3);
const prev = (h: number) => (h & ~3) | ((h + 3) & 3);

function topology(level: Level): Topology {
  const { faces, onBoundary } = level;
  const vertexCount = level.positions.length / 3;
  const halfEdges = faces.length;
  const twin = new Int32Array(halfEdges).fill(-1);
  const edges = new Map<number, number>();
  for (let h = 0; h < halfEdges; h++) {
    edges.set(faces[h]! * vertexCount + faces[next(h)]!, h);
  }
  const faceCount = new Int32Array(vertexCount);
  const cut = new Uint8Array(vertexCount);
  const boundary = new Uint8Array(vertexCount);
  const outgoing = new Int32Array(vertexCount).fill(-1);
  for (let h = 0; h < halfEdges; h++) {
    const a = faces[h]!;
    const b = faces[next(h)]!;
    faceCount[a]!++;
    const t = edges.get(b * vertexCount + a);
    if (t !== undefined) {
      twin[h] = t;
    } else if (onBoundary[h]) {
      boundary[a] = 1;
      boundary[b] = 1;
    } else {
      cut[a] = 1;
      cut[b] = 1;
    }
    if (outgoing[a] === -1) {
      outgoing[a] = h;
    }
  }
  // A boundary vertex's ring starts at its outgoing boundary half-edge.
  for (let v = 0; v < vertexCount; v++) {
    if (boundary[v] && !cut[v]) {
      let h = outgoing[v]!;
      for (let k = 0; k < faceCount[v]! && twin[h]! >= 0; k++) {
        h = next(twin[h]!);
      }
      outgoing[v] = h;
    }
  }
  const bytes =
    twin.byteLength +
    faceCount.byteLength +
    cut.byteLength +
    boundary.byteLength +
    outgoing.byteLength;
  return { twin, faceCount, cut, boundary, outgoing, bytes };
}

/** The ring around a complete vertex, from half-edge `h` (leaving it): edge neighbors e and diagonals f, f[k] between e[k] and e[k + 1]. */
function ring(
  level: Level,
  topo: Topology,
  h: number,
  e: number[],
  f: number[],
): number {
  const { faces } = level;
  e.length = 0;
  f.length = 0;
  const n = topo.faceCount[faces[h]!]!;
  for (let k = 0; k < n; k++) {
    e.push(faces[next(h)]!);
    f.push(faces[next(next(h))]!);
    const t = topo.twin[prev(h)]!;
    if (t < 0) {
      // A boundary: the last edge neighbor closes the ring.
      e.push(faces[prev(h)]!);
      break;
    }
    h = t;
  }
  return n;
}

/** The limit position of a complete vertex, into `out` at `o`. */
function limitPosition(
  level: Level,
  topo: Topology,
  v: number,
  e: number[],
  f: number[],
  out: Float64Array,
  o: number,
): void {
  const p = level.positions;
  const n = ring(level, topo, topo.outgoing[v]!, e, f);
  for (let d = 0; d < 3; d++) {
    const x = p[v * 3 + d]!;
    if (topo.boundary[v]) {
      out[o + d] =
        n === 1
          ? x
          : (p[e[0]! * 3 + d]! + 4 * x + p[e[e.length - 1]! * 3 + d]!) / 6;
    } else {
      let s = n * n * x;
      for (let k = 0; k < n; k++) {
        s += 4 * p[e[k]! * 3 + d]! + p[f[k]! * 3 + d]!;
      }
      out[o + d] = s / (n * (n + 5));
    }
  }
}

/** Whether a vertex is regular: valence 4 inside; two faces on a boundary, or one at a corner. */
function regular(topo: Topology, v: number): boolean {
  const n = topo.faceCount[v]!;
  return topo.boundary[v] ? n === 2 || n === 1 : n === 4;
}

/**
 * The 4 × 4 B-spline points of a regular face (indices j·4 + i, i along u),
 * with -1 where the boundary leaves none; then filled with phantom points.
 */
function bsplineNet(
  level: Level,
  topo: Topology,
  face: number,
  grid: Int32Array,
  out: Float64Array,
): void {
  const { faces } = level;
  const { twin } = topo;
  grid.fill(-1);
  // Per corner: its slot, and the slots of p (beside it, across its edge),
  // q (beside the next corner, across the same edge) and s (its diagonal).
  const SLOTS = [
    [5, 1, 2, 0],
    [6, 7, 11, 3],
    [10, 14, 13, 15],
    [9, 8, 4, 12],
  ] as const;
  for (let i = 0; i < 4; i++) {
    const h = face * 4 + i;
    const [slot, sp, sq, ss] = SLOTS[i]!;
    grid[slot] = faces[h]!;
    const t = twin[h]!;
    if (t >= 0) {
      grid[sp] = faces[next(next(t))]!;
      grid[sq] = faces[prev(t)]!;
      const k = twin[next(t)]!;
      if (k >= 0) {
        grid[ss] = faces[prev(k)]!;
      }
    }
  }
  const p = level.positions;
  for (let s = 0; s < 16; s++) {
    if (grid[s]! >= 0) {
      for (let d = 0; d < 3; d++) {
        out[s * 3 + d] = p[grid[s]! * 3 + d]!;
      }
    }
  }
  const known = (s: number) => grid[s]! >= 0;
  const mirror = (s: number, a: number, b: number) => {
    for (let d = 0; d < 3; d++) {
      out[s * 3 + d] = 2 * out[a * 3 + d]! - out[b * 3 + d]!;
    }
    grid[s] = -2;
  };
  const right = twin[face * 4 + 1]! < 0;
  const left = twin[face * 4 + 3]! < 0;
  // Edge rows and columns beside the face.
  for (const i of [1, 2]) {
    if (!known(i)) {
      mirror(i, 4 + i, 8 + i);
    }
    if (!known(12 + i)) {
      mirror(12 + i, 8 + i, 4 + i);
    }
    if (!known(i * 4)) {
      mirror(i * 4, i * 4 + 1, i * 4 + 2);
    }
    if (!known(i * 4 + 3)) {
      mirror(i * 4 + 3, i * 4 + 2, i * 4 + 1);
    }
  }
  // Corners: across the boundary side they lie beyond.
  const corner = (
    s: number,
    sideU: boolean,
    uA: number,
    uB: number,
    vA: number,
    vB: number,
  ) => {
    if (known(s) || grid[s] === -2) {
      return;
    }
    if (sideU) {
      mirror(s, uA, uB);
    } else {
      mirror(s, vA, vB);
    }
  };
  corner(0, left, 1, 2, 4, 8);
  corner(3, right, 2, 1, 7, 11);
  corner(12, left, 13, 14, 8, 4);
  corner(15, right, 14, 13, 11, 7);
}

/** B-spline net (16 × 3) to Bézier net (16 × 3), into `out` at `o`. */
function toBezier(net: Float64Array, out: Float64Array, o: number): void {
  for (let j = 0; j < 4; j++) {
    const rj = TO_BEZIER[j]!;
    for (let i = 0; i < 4; i++) {
      const ri = TO_BEZIER[i]!;
      for (let d = 0; d < 3; d++) {
        let s = 0;
        for (let b = 0; b < 4; b++) {
          const wb = rj[b]!;
          if (wb === 0) {
            continue;
          }
          for (let a = 0; a < 4; a++) {
            const wa = ri[a]!;
            if (wa !== 0) {
              s += wb * wa * net[(b * 4 + a) * 3 + d]!;
            }
          }
        }
        out[o + (j * 4 + i) * 3 + d] = s;
      }
    }
  }
}

/** Per corner of a face: Bézier slots of its point, the edge point toward e₀ (the next corner), toward e₁ (the previous corner), and the interior point. */
const CAP_SLOTS = [
  [0, 1, 4, 5],
  [3, 7, 2, 6],
  [15, 14, 11, 10],
  [12, 8, 13, 9],
] as const;

/** An end cap's Bézier net, into `out` at `o`. */
function capNet(
  level: Level,
  topo: Topology,
  face: number,
  e: number[],
  f: number[],
  limits: Float64Array,
  out: Float64Array,
  o: number,
): void {
  const p = level.positions;
  const { faces } = level;
  for (let i = 0; i < 4; i++) {
    limitPosition(level, topo, faces[face * 4 + i]!, e, f, limits, i * 3);
  }
  for (let i = 0; i < 4; i++) {
    const h = face * 4 + i;
    const v = faces[h]!;
    const [sp, se0, se1, si] = CAP_SLOTS[i]!;
    const P = i * 3;
    if (topo.boundary[v]) {
      // Flat: a third of the way to the neighbors' limit positions.
      const n0 = ((i + 1) & 3) * 3;
      const n1 = ((i + 3) & 3) * 3;
      for (let d = 0; d < 3; d++) {
        const a = limits[P + d]!;
        const b0 = (2 * a + limits[n0 + d]!) / 3;
        const b1 = (2 * a + limits[n1 + d]!) / 3;
        out[o + sp * 3 + d] = a;
        out[o + se0 * 3 + d] = b0;
        out[o + se1 * 3 + d] = b1;
        out[o + si * 3 + d] = b0 + b1 - a;
      }
      continue;
    }
    const n = ring(level, topo, h, e, f);
    const scale = (tangentScale(n) * 0.5) / (n + 5);
    for (let d = 0; d < 3; d++) {
      const x = (k: number) => p[e[(k + n) % n]! * 3 + d]!;
      const y = (k: number) => p[f[(k + n) % n]! * 3 + d]!;
      // The tangent toward e₀ and toward e₁: OpenSubdiv's arrangement of
      // Loop and Schaefer's weights, rotated by one for e₁.
      let t0 = 0;
      let t1 = 0;
      for (let k = 0; k < n; k++) {
        const w = 2 * x(k - 1) + y(k - 1) + 4 * x(k) + y(k) + 2 * x(k + 1);
        t0 += scale * Math.cos((2 * Math.PI * k) / n) * w;
        t1 += scale * Math.cos((2 * Math.PI * (k - 1)) / n) * w;
      }
      const a = limits[P + d]!;
      out[o + sp * 3 + d] = a;
      out[o + se0 * 3 + d] = a + t0;
      out[o + se1 * 3 + d] = a + t1;
      out[o + si * 3 + d] =
        (n * p[v * 3 + d]! + 2 * (x(0) + x(1)) + y(0)) / (n + 5);
    }
  }
}

/** Subdivides the faces `refine` with their neighbors; returns the next level and where each refined face's children are. */
function subdivide(
  level: Level,
  topo: Topology,
  refine: Int32Array,
  ledger: Ledger,
): { level: Level; children: Int32Array; regionFaces: number } {
  const { faces, positions: p, onBoundary } = level;
  const { twin } = topo;
  const vertexCount = p.length / 3;
  const faceCount = faces.length / 4;
  // The region: every face sharing a vertex with a face to refine.
  const marked = new Uint8Array(vertexCount);
  for (const face of refine) {
    for (let i = 0; i < 4; i++) {
      marked[faces[face * 4 + i]!] = 1;
    }
  }
  const region: number[] = [];
  for (let face = 0; face < faceCount; face++) {
    for (let i = 0; i < 4; i++) {
      if (marked[faces[face * 4 + i]!]) {
        region.push(face);
        break;
      }
    }
  }
  // New vertices: face points, edge points, vertex points.
  const facePoint = new Int32Array(faceCount).fill(-1);
  const edgePoint = new Int32Array(faces.length).fill(-1);
  const vertexPoint = new Int32Array(vertexCount).fill(-1);
  const regionVertices: number[] = [];
  let count = 0;
  for (const face of region) {
    facePoint[face] = count++;
    for (let i = 0; i < 4; i++) {
      const h = face * 4 + i;
      if (edgePoint[h]! < 0) {
        edgePoint[h] = count;
        if (twin[h]! >= 0) {
          edgePoint[twin[h]!] = count;
        }
        count++;
      }
      const v = faces[h]!;
      if (vertexPoint[v]! < 0) {
        vertexPoint[v] = count++;
        regionVertices.push(v);
      }
    }
  }
  const scratch =
    marked.byteLength +
    facePoint.byteLength +
    edgePoint.byteLength +
    vertexPoint.byteLength;
  ledger.hold(scratch);
  const positions = new Float64Array(count * 3);
  ledger.hold(positions.byteLength);
  const centroid = (face: number, d: number) =>
    (p[faces[face * 4]! * 3 + d]! +
      p[faces[face * 4 + 1]! * 3 + d]! +
      p[faces[face * 4 + 2]! * 3 + d]! +
      p[faces[face * 4 + 3]! * 3 + d]!) /
    4;
  const e: number[] = [];
  const f: number[] = [];
  for (const face of region) {
    for (let d = 0; d < 3; d++) {
      positions[facePoint[face]! * 3 + d] = centroid(face, d);
    }
    for (let i = 0; i < 4; i++) {
      const h = face * 4 + i;
      const a = faces[h]!;
      const b = faces[next(h)]!;
      const t = twin[h]!;
      const ep = edgePoint[h]! * 3;
      for (let d = 0; d < 3; d++) {
        const mid = p[a * 3 + d]! + p[b * 3 + d]!;
        positions[ep + d] =
          t >= 0
            ? (mid + centroid(face, d) + centroid(t >> 2, d)) / 4
            : mid / 2;
      }
    }
  }
  for (const v of regionVertices) {
    const vp = vertexPoint[v]! * 3;
    if (topo.cut[v]) {
      // Outside what the faces to refine need: never read.
      for (let d = 0; d < 3; d++) {
        positions[vp + d] = p[v * 3 + d]!;
      }
      continue;
    }
    const n = ring(level, topo, topo.outgoing[v]!, e, f);
    for (let d = 0; d < 3; d++) {
      const x = p[v * 3 + d]!;
      if (topo.boundary[v]) {
        positions[vp + d] =
          n === 1
            ? x
            : (p[e[0]! * 3 + d]! + 6 * x + p[e[e.length - 1]! * 3 + d]!) / 8;
      } else {
        // (Q + 2R + (n - 3) S) / n: Q the faces' points, R the edges' midpoints.
        let q = 0;
        let r = 0;
        let h = topo.outgoing[v]!;
        for (let k = 0; k < n; k++) {
          q += centroid(h >> 2, d);
          r += (x + p[faces[next(h)]! * 3 + d]!) / 2;
          h = twin[prev(h)]!;
        }
        positions[vp + d] = (q / n + (2 * r) / n + (n - 3) * x) / n;
      }
    }
  }
  // Children: corner i of a face keeps the face's orientation.
  const childFaces = new Int32Array(region.length * 16);
  const childTags = new Int32Array(region.length * 12);
  const childBoundary = new Uint8Array(region.length * 16);
  ledger.hold(
    childFaces.byteLength + childTags.byteLength + childBoundary.byteLength,
  );
  const parentChild = new Int32Array(faceCount).fill(-1);
  ledger.hold(parentChild.byteLength);
  region.forEach((face, r) => {
    parentChild[face] = r * 4;
    const V = [0, 1, 2, 3].map((i) => vertexPoint[faces[face * 4 + i]!]!);
    const E = [0, 1, 2, 3].map((i) => edgePoint[face * 4 + i]!);
    const F = facePoint[face]!;
    // A child half-edge is on the boundary when its parent's is: twinless and flagged.
    const B = [0, 1, 2, 3].map((i) =>
      twin[face * 4 + i]! < 0 && onBoundary[face * 4 + i] ? 1 : 0,
    );
    const quads = [
      [V[0]!, E[0]!, F, E[3]!],
      [E[0]!, V[1]!, E[1]!, F],
      [F, E[1]!, V[2]!, E[2]!],
      [E[3]!, F, E[2]!, V[3]!],
    ];
    // The half-edges that are halves of the parent's edges.
    const halves = [
      [B[0]!, 0, 0, B[3]!],
      [B[0]!, B[1]!, 0, 0],
      [0, B[1]!, B[2]!, 0],
      [0, 0, B[2]!, B[3]!],
    ];
    const tu = level.tags[face * 3 + 1]! * 2;
    const tv = level.tags[face * 3 + 2]! * 2;
    const du = [0, 1, 1, 0];
    const dv = [0, 0, 1, 1];
    for (let c = 0; c < 4; c++) {
      const child = r * 4 + c;
      childFaces.set(quads[c]!, child * 4);
      childBoundary.set(halves[c]!, child * 4);
      childTags[child * 3] = level.tags[face * 3]!;
      childTags[child * 3 + 1] = tu + du[c]!;
      childTags[child * 3 + 2] = tv + dv[c]!;
    }
  });
  const children = new Int32Array(refine.length);
  refine.forEach((face, k) => (children[k] = parentChild[face]!));
  ledger.drop(scratch + parentChild.byteLength);
  return {
    level: {
      positions,
      faces: childFaces,
      tags: childTags,
      onBoundary: childBoundary,
    },
    children,
    regionFaces: region.length,
  };
}

function levelBytes(level: Level): number {
  return (
    level.positions.byteLength +
    level.faces.byteLength +
    level.tags.byteLength +
    level.onBoundary.byteLength
  );
}

/** Converts a quad control mesh to Bézier patches, isolating extraordinary vertices to `maxLevel`. */
export function catmarkToBezier(
  mesh: ControlMesh,
  maxLevel: number,
): { patches: BezierPatches; stats: CatmarkStats } {
  const faceCount = mesh.indices.length / 4;
  if (!Number.isInteger(faceCount)) {
    throw new Error("catmarkToBezier: quads only");
  }
  const ledger = new Ledger();
  const tags = new Int32Array(faceCount * 3);
  for (let face = 0; face < faceCount; face++) {
    tags[face * 3] = face;
  }
  let level: Level = {
    positions: mesh.positions,
    faces: mesh.indices,
    tags,
    // At the cage, every half-edge without a twin is the mesh's boundary.
    onBoundary: new Uint8Array(mesh.indices.length).fill(1),
  };
  ledger.hold(levelBytes(level));
  const points = new Grow(new Float64Array(48 * faceCount), ledger);
  const params = new Grow(new Int32Array(4 * faceCount), ledger);
  const caps = new Grow(new Uint8Array(faceCount), ledger);
  let active: Int32Array = Int32Array.from({ length: faceCount }, (_, i) => i);
  const grid = new Int32Array(16);
  const net = new Float64Array(48);
  const limits = new Float64Array(12);
  const e: number[] = [];
  const f: number[] = [];
  let regularPatches = 0;
  let capPatches = 0;
  let facesRefined = 0;
  let depth = 0;
  for (; ; depth++) {
    const topo = topology(level);
    ledger.hold(topo.bytes);
    const refine: number[] = [];
    for (const face of active) {
      let isRegular = true;
      for (let i = 0; i < 4; i++) {
        const v = level.faces[face * 4 + i]!;
        if (topo.cut[v]) {
          throw new Error(
            `catmarkToBezier: face ${face} at level ${depth} lies on the refined region's edge`,
          );
        }
        if (!regular(topo, v)) {
          isRegular = false;
        }
      }
      if (!isRegular && depth < maxLevel) {
        refine.push(face);
        continue;
      }
      points.reserve(48);
      params.reserve(4);
      caps.reserve(1);
      if (isRegular) {
        bsplineNet(level, topo, face, grid, net);
        toBezier(net, points.data, points.length);
        regularPatches++;
      } else {
        capNet(level, topo, face, e, f, limits, points.data, points.length);
        caps.data[caps.length] = 1;
        capPatches++;
      }
      points.length += 48;
      caps.length++;
      params.data.set(
        [
          level.tags[face * 3]!,
          depth,
          level.tags[face * 3 + 1]!,
          level.tags[face * 3 + 2]!,
        ],
        params.length,
      );
      params.length += 4;
    }
    if (refine.length === 0) {
      ledger.drop(topo.bytes);
      break;
    }
    const step = subdivide(level, topo, Int32Array.from(refine), ledger);
    facesRefined += step.regionFaces;
    ledger.drop(topo.bytes);
    if (depth > 0) {
      ledger.drop(levelBytes(level));
    }
    level = step.level;
    // Every child of a refined face is active at the next level.
    const children = new Int32Array(step.children.length * 4);
    for (let k = 0; k < step.children.length; k++) {
      for (let c = 0; c < 4; c++) {
        children[k * 4 + c] = step.children[k]! + c;
      }
    }
    active = children;
  }
  const patches: BezierPatches = {
    count: params.length / 4,
    points: points.take(),
    params: params.take(),
    caps: caps.take(),
  };
  const outputBytes =
    patches.points.byteLength +
    patches.params.byteLength +
    patches.caps!.byteLength;
  return {
    patches,
    stats: {
      levels: depth,
      facesRefined,
      regularPatches,
      capPatches,
      peakBytes: ledger.peak,
      outputBytes,
    },
  };
}
