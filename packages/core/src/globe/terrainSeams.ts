// Watertight terrain seams with no skirts (CS-1640's spike, landed by
// CS-1734): the pure parts. The decoder (quantizedMesh.ts) places every
// tile's vertices through it, and the tileset (streaming/tileSeams.ts) plans
// the seams of each drawn set here and builds each one in a worker
// (`runStitchJob`). docs/design/terrain-seams-spike.md has the spike's
// measurements.
//
// CS-1292's zipper strips left the seams between matched edges open. Its
// hypothesis: two tiles place a shared vertex from different centers in
// float32, so the same point lands on two different render-space positions.
// Two changes close that, and this module holds both:
//
// - Bit-identical placement. Each tile's center is a whole number of meters,
//   and each vertex's Earth-fixed position is snapped to a power-of-two grid
//   fine enough for the tile (`seamGrid`), so its offset from any center
//   within four tile radii is exact in float32. The vertex stage then adds
//   the whole-meter offset from the eye to that exact offset before anything
//   else (`exactRender`): the sum is the correctly rounded value of one real
//   number, the vertex's offset from the eye's whole meters, whichever draw
//   holds the vertex. Today's path (`centerRender`) rounds the center's
//   offset from the eye first, differently for each center.
// - Stitches with no T-junctions. Across every drawn edge, matched or not, a
//   strip zips the tile's edge polyline to its neighbors' (`stitchEdge`),
//   using only the tiles' own vertices: a coarse edge against the run of its
//   finer neighbors, joints included, so every polyline segment on either
//   side is a triangle edge on the other. Triangles whose vertices coincide
//   are dropped, so a vertex both tiles place at the same float64 value is
//   simply shared. Where three or four tiles meet, a corner patch closes the
//   sliver between their corner vertices.
//
// A tile's vertex buffer is shared by every view and shadow cascade, and each
// draws its own neighbors, so the stitches are separate draws (one per set
// of drawn tiles that agrees) rather than rewritten tile vertices.

import { Ellipsoid } from "../math/ellipsoid.ts";
import {
  HEIGHT_NORMAL_ATTRIBUTE,
  HEIGHT_PROFILE_ATTRIBUTE,
} from "./heightNormal.ts";
import { splitHigh } from "../math/transforms.ts";
import type { Rectangle, TerrainHeights } from "./quantizedMesh.ts";
import {
  EAST,
  edgeNeighbors,
  edgePolylines,
  indexDrawn,
  NORTH,
  SOUTH,
  WEST,
  type CrackTile,
} from "./terrainCracks.ts";

const QUANTIZED_MAX = 32767;
const OPPOSITE = [EAST, NORTH, WEST, SOUTH] as const;
/** Below this, two along-edge positions are one (radians). */
const ALONG_EPSILON = 1e-12;

/**
 * How many tile radii a vertex's offset from a center may span and stay
 * exact in float32: a stitch's draw holds a coarser neighbor's vertices
 * relative to a finer tile's center.
 */
export const SEAM_HEADROOM = 4;

/**
 * The grid a tile's vertices are snapped to, meters: the finest power of two
 * whose 2^24 steps span `SEAM_HEADROOM` times the tile's radius. About
 * 0.5 mm for a tile 1.5 km in radius (level 14 of the geographic tiling),
 * which is within a factor of four of float32's own step at that offset.
 * The bound holds while the grid is at most 1 m: a tile more than about
 * 4.2 Mm in radius (level 0 and 1) gets a grid of 1 m or more, and its
 * offsets from a whole-meter center may then not be exact in float32, so
 * those tiles aren't watertight, and a host should leave them out.
 */
export function seamGrid(radius: number): number {
  const span = Math.max(SEAM_HEADROOM * radius, 1);
  return 2 ** Math.ceil(Math.log2(span / 2 ** 24));
}

/** `x` on a power-of-two grid `g` (exact: the division and product are). */
export function snap(x: number, g: number): number {
  return Math.round(x / g) * g;
}

/** A tile's center, whole meters, so its split position has no fraction. */
export function seamCenter(
  center: readonly [number, number, number],
): [number, number, number] {
  return [Math.round(center[0]), Math.round(center[1]), Math.round(center[2])];
}

const ellipsoid = Ellipsoid.WGS84;
const carto = { longitude: 0, latitude: 0, height: 0 };
const scratch = new Float64Array(3);

/**
 * Where a tile's quantized vertex `i` lies, Earth-fixed, snapped to `grid`
 * (into `out`), and its height above the ellipsoid; with `up`, the
 * ellipsoid's unit normal there (the `(n̂, h)` profile a vertical
 * exaggeration reads). The decoder (quantizedMesh.ts) places a watertight
 * tile's vertices through this function, and a stitch places its copies of
 * them through it too, so both hold the same float64 value.
 */
export function seamVertex(
  heights: TerrainHeights,
  rect: Rectangle,
  i: number,
  grid: number,
  out: Float64Array,
  up?: Float64Array,
): number {
  const uu = heights.u[i]! / QUANTIZED_MAX;
  const vv = heights.v[i]! / QUANTIZED_MAX;
  const range = heights.maximumHeight - heights.minimumHeight;
  carto.longitude = rect.west + uu * (rect.east - rect.west);
  carto.latitude = rect.south + vv * (rect.north - rect.south);
  carto.height =
    heights.minimumHeight + (heights.h[i]! / QUANTIZED_MAX) * range;
  ellipsoid.cartographicToCartesian(carto, scratch);
  out[0] = snap(scratch[0]!, grid);
  out[1] = snap(scratch[1]!, grid);
  out[2] = snap(scratch[2]!, grid);
  if (up) {
    ellipsoid.geodeticSurfaceNormalCartographic(carto, up);
  }
  return carto.height;
}

/** Vertex `i`'s longitude and latitude, radians, as `seamVertex` reads them. */
export function seamLocation(
  heights: TerrainHeights,
  rect: Rectangle,
  i: number,
): [number, number] {
  return [
    rect.west + (heights.u[i]! / QUANTIZED_MAX) * (rect.east - rect.west),
    rect.south + (heights.v[i]! / QUANTIZED_MAX) * (rect.north - rect.south),
  ];
}

type Vec3Like = ArrayLike<number>;

/**
 * The vertex stage's watertight path, in float32 (surface.slang, a seam
 * draw): `center` whole meters, `local` the stored float32 offset,
 * `eyeHi` and `eyeLo` the eye split as `splitVec3` splits it, `move` a
 * placement's displacement (a vertical exaggeration's lift; 0 for none).
 * The whole-meter offset from the eye is exact in float32 while it is at
 * most 2^24 m (16.7 Mm); it is added to the local offset first: one rounding
 * of the vertex's offset from the eye's whole meters. Beyond 2^24 m (an eye
 * that far from the tile), the offset itself rounds to a multiple of 2 m or
 * more, differently for each center, so bit-identity between draws isn't
 * promised there (the error stays within the float32 step at that distance).
 * Then the move, then the eye's fraction.
 */
export function exactRender(
  center: Vec3Like,
  local: Vec3Like,
  eyeHi: Vec3Like,
  eyeLo: Vec3Like,
  move: Vec3Like = [0, 0, 0],
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const whole = Math.fround(center[k]! - eyeHi[k]!);
    const s = Math.fround(whole + local[k]!);
    out[k] = Math.fround(Math.fround(s + move[k]!) - eyeLo[k]!);
  }
  return out;
}

/**
 * Today's path, in float32, for comparison: the center's offset from the
 * eye (common.slang `SplitPosition.difference`), rounded, then the local
 * offset added (an identity rotation's `mul`), then the move.
 */
export function centerRender(
  center: Vec3Like,
  local: Vec3Like,
  eyeHi: Vec3Like,
  eyeLo: Vec3Like,
  move: Vec3Like = [0, 0, 0],
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const hi = splitHigh(center[k]!);
    const lo = Math.fround(center[k]! - hi);
    const rel = Math.fround(hi - eyeHi[k]! + Math.fround(lo - eyeLo[k]!));
    out[k] = Math.fround(Math.fround(local[k]! + move[k]!) + rel);
  }
  return out;
}

/** How a terrain tile was decoded for watertight seams (quantizedMesh.ts). */
export interface SeamInfo {
  /** Its center, whole meters (`seamCenter`). */
  center: readonly [number, number, number];
  /** Its vertices' grid, meters (`seamGrid`). */
  grid: number;
  /** Its skirts' depth, meters, the same on every edge. */
  skirt?: number;
  /** Its vertices on each edge (west, south, east, north), sorted along it. */
  edges?: readonly Uint32Array[];
}

/** What `buildSeams` reads of a drawn terrain tile. */
export interface SeamTile extends CrackTile {
  /** How it was decoded for watertight seams; undefined: it wasn't (no seams). */
  seam?: SeamInfo;
}

/** One vertex of a stitch: a tile's own vertex, by its index in the tile's heights. */
export interface SeamRef<T extends SeamTile> {
  tile: T;
  vertex: number;
}

/** A stitch: triangles of the tiles' own vertices. */
export interface Seam<T extends SeamTile> {
  /** Its tiles and their edges: stable while they stay drawn and resident. */
  key: string;
  kind: "edge" | "corner";
  /** The tiles whose vertices it joins. */
  tiles: T[];
  /** Three refs a triangle. */
  triangles: SeamRef<T>[];
}

/** The stitches of one drawn set, and the edges they close. */
export interface SeamSet<T extends SeamTile> {
  seams: Seam<T>[];
  /** Per tile with a seam, its edges (west, south, east, north) a seam closes. */
  closed: Map<T, [boolean, boolean, boolean, boolean]>;
  /**
   * Edges a tile would stitch but didn't, by why: no drawn neighbor (the
   * drawn set's border, or a pole), a neighbor in a morph, a neighbor not
   * decoded watertight or without heights, or neighbors that leave part of
   * the edge uncovered or overlap.
   */
  skipped: { border: number; morph: number; plain: number; cover: number };
  /**
   * Points where seams end and the slivers there don't close into one cycle:
   * the drawn set's border, where no tile lies beyond.
   */
  openCorners: number;
}

/** A tile's edge polyline as refs, sorted along the edge. */
interface Side<T extends SeamTile> {
  along: number[];
  refs: SeamRef<T>[];
}

function side<T extends SeamTile>(tile: T, edge: number): Side<T> {
  const p = edgePolylines(tile.heights!, tile.rectangle)[edge]!;
  return {
    along: Array.from(p.along),
    refs: Array.from(p.vertex, (vertex) => ({ tile, vertex })),
  };
}

function tileKey(t: SeamTile): string {
  return `${t.level}/${t.x}/${t.y}`;
}

/**
 * The run of `edge`'s neighbors, in order along it, as one side: each
 * neighbor's facing polyline, end to end, with both vertices at each joint.
 * Undefined unless they cover `own` exactly, with no gap and no overlap.
 */
function neighborSide<T extends SeamTile>(
  own: Side<T>,
  neighbors: readonly T[],
  edge: number,
): Side<T> | undefined {
  const parts = neighbors
    .map((n) => side(n, OPPOSITE[edge]!))
    .filter((s) => s.along.length >= 2)
    .sort((a, b) => a.along[0]! - b.along[0]!);
  const run: Side<T> = { along: [], refs: [] };
  let reach = own.along[0]!;
  for (const part of parts) {
    if (Math.abs(part.along[0]! - reach) > ALONG_EPSILON) {
      return undefined;
    }
    run.along.push(...part.along);
    run.refs.push(...part.refs);
    reach = part.along[part.along.length - 1]!;
  }
  if (Math.abs(reach - own.along[own.along.length - 1]!) > ALONG_EPSILON) {
    return undefined;
  }
  return run;
}

/**
 * Zips two sides that span the same stretch of an edge, vertex to vertex in
 * order along it: every segment of either is an edge of one triangle.
 */
function zip<T extends SeamTile>(a: Side<T>, b: Side<T>): SeamRef<T>[] {
  const out: SeamRef<T>[] = [];
  let i = 0;
  let j = 0;
  const na = a.refs.length;
  const nb = b.refs.length;
  while (i < na - 1 || j < nb - 1) {
    const advanceA =
      j === nb - 1 || (i < na - 1 && a.along[i + 1]! <= b.along[j + 1]!);
    if (advanceA) {
      out.push(a.refs[i]!, b.refs[j]!, a.refs[i + 1]!);
      i++;
    } else {
      out.push(a.refs[i]!, b.refs[j]!, b.refs[j + 1]!);
      j++;
    }
  }
  return out;
}

/** A ref's watertight position, Earth-fixed, cached per tile and vertex. */
export class SeamPositions<T extends SeamTile> {
  private readonly cache = new Map<T, Map<number, Float64Array>>();

  get(r: SeamRef<T>): Float64Array {
    let byTile = this.cache.get(r.tile);
    if (!byTile) {
      byTile = new Map();
      this.cache.set(r.tile, byTile);
    }
    let p = byTile.get(r.vertex);
    if (!p) {
      p = new Float64Array(3);
      seamVertex(
        r.tile.heights!,
        r.tile.rectangle,
        r.vertex,
        r.tile.seam!.grid,
        p,
      );
      byTile.set(r.vertex, p);
    }
    return p;
  }

  key(r: SeamRef<T>): string {
    const p = this.get(r);
    return `${p[0]},${p[1]},${p[2]}`;
  }
}

/**
 * Whether the triangle (a, b, c) winds counterclockwise seen from outside the
 * Earth: the tiles' own triangles do (quantized-mesh's order, east then
 * north), and `windsOutward` is the one test of it, for stitches and tests.
 */
export function windsOutward(
  a: Float64Array,
  b: Float64Array,
  c: Float64Array,
): boolean {
  const ux = b[0]! - a[0]!;
  const uy = b[1]! - a[1]!;
  const uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!;
  const vy = c[1]! - a[1]!;
  const vz = c[2]! - a[2]!;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return nx * a[0]! + ny * a[1]! + nz * a[2]! >= 0;
}

/**
 * Keeps the triangles whose three positions differ, each wound like the
 * tiles' own (a zip's order flips with the edge it runs along, and a corner
 * fan's with the way its cycle was walked).
 */
function nonDegenerate<T extends SeamTile>(
  triangles: SeamRef<T>[],
  at: SeamPositions<T>,
): SeamRef<T>[] {
  const out: SeamRef<T>[] = [];
  for (let k = 0; k < triangles.length; k += 3) {
    const a = at.key(triangles[k]!);
    const b = at.key(triangles[k + 1]!);
    const c = at.key(triangles[k + 2]!);
    if (a !== b && b !== c && a !== c) {
      const [r0, r1, r2] = [
        triangles[k]!,
        triangles[k + 1]!,
        triangles[k + 2]!,
      ];
      if (windsOutward(at.get(r0), at.get(r1), at.get(r2))) {
        out.push(r0, r1, r2);
      } else {
        out.push(r0, r2, r1);
      }
    }
  }
  return out;
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** A point on the ground, as a key that tiles sharing the point agree on. */
export function groundKey(lon: number, lat: number): string {
  return `${Math.round(lon * 1e8)}/${Math.round(lat * 1e8)}`;
}

/** Where a ref lies on the ground (`groundKey`). */
function pointKey<T extends SeamTile>(r: SeamRef<T>): string {
  const [lon, lat] = seamLocation(r.tile.heights!, r.tile.rectangle, r.vertex);
  return groundKey(lon, lat);
}

/**
 * The ground points at the two ends of a tile's edge (`groundKey`), as
 * `seamLocation` reads its corner vertices: where a seam along the edge may
 * end, and a corner patch may start.
 */
export function edgeEnds(rect: Rectangle, edge: number): [string, string] {
  const lon = (q: number) =>
    rect.west + (q / QUANTIZED_MAX) * (rect.east - rect.west);
  const lat = (q: number) =>
    rect.south + (q / QUANTIZED_MAX) * (rect.north - rect.south);
  const fixed = edge === WEST || edge === SOUTH ? 0 : QUANTIZED_MAX;
  return edge === WEST || edge === EAST
    ? [groundKey(lon(fixed), lat(0)), groundKey(lon(fixed), lat(QUANTIZED_MAX))]
    : [
        groundKey(lon(0), lat(fixed)),
        groundKey(lon(QUANTIZED_MAX), lat(fixed)),
      ];
}

/** What `planSeams` finds of one drawn set: the edges to stitch, before any geometry. */
export interface SeamPlan<T extends SeamTile> {
  edges: PlannedEdge<T>[];
  /** Edges a tile would stitch but won't, by why (`SeamSet.skipped`). */
  skipped: { border: number; morph: number; plain: number; cover: number };
}

/** One edge to stitch: a tile's, against the run of its neighbors across it. */
export interface PlannedEdge<T extends SeamTile> {
  /** The tiles and the edge: stable while they stay drawn. */
  key: string;
  tile: T;
  edge: number;
  /** Same level or finer, in no particular order. */
  neighbors: T[];
}

/**
 * Whether `neighbors` (each at `tile`'s level or finer) cover `edge` of
 * `tile` exactly, with no gap and no overlap, by quadtree address alone:
 * each spans a run of the finest level's rows (west and east) or columns
 * (south and north), and the runs must meet end to end.
 */
export function coversEdge(
  tile: SeamTile,
  edge: number,
  neighbors: readonly SeamTile[],
): boolean {
  if (neighbors.length === 0) {
    return false;
  }
  const finest = Math.max(tile.level, ...neighbors.map((n) => n.level));
  const byRow = edge === WEST || edge === EAST;
  const span = (t: SeamTile): [number, number] => {
    const scale = 2 ** (finest - t.level);
    const at = byRow ? t.y : t.x;
    return [at * scale, (at + 1) * scale];
  };
  const runs = neighbors.map(span).sort((a, b) => a[0] - b[0]);
  const [lo, hi] = span(tile);
  let reach = lo;
  for (const [a, b] of runs) {
    if (a !== reach) {
      return false;
    }
    reach = b;
  }
  return reach === hi;
}

/**
 * The edges that close a drawn set of terrain tiles' seams with no skirts,
 * by quadtree address: no geometry, so it is cheap enough for the page each
 * time the drawn set changes, and the stitches themselves are built per
 * edge (`stitchEdge`), in a worker (`runStitchJob`). Each edge is stitched
 * once: by the coarser side, against the run of its finer neighbors;
 * between tiles of one level, by the tile whose edge is east or north. An
 * edge isn't stitched (and keeps its skirt) where a pole lies across it, no
 * neighbor is drawn, a neighbor isn't watertight or has no heights, or the
 * neighbors leave part of it uncovered or overlap. `exclude` leaves out
 * every edge that touches one of its tiles (a morph in progress, which moves
 * its vertices off their stored positions).
 */
export function planSeams<T extends SeamTile>(
  drawn: Iterable<T>,
  exclude: ReadonlySet<T> = new Set(),
): SeamPlan<T> {
  const all = [...drawn];
  const tiles = all.filter((t) => t.heights && t.seam);
  // Every drawn tile, watertight or not, to tell a plain neighbor from none.
  const everyIndex = indexDrawn(all);
  const index = indexDrawn(tiles);
  const skipped = { border: 0, morph: 0, plain: 0, cover: 0 };
  const edges: PlannedEdge<T>[] = [];
  for (const tile of tiles) {
    if (exclude.has(tile)) {
      continue;
    }
    for (let e = 0; e < 4; e++) {
      const neighbors = edgeNeighbors(index, tile, e);
      if (!neighbors || neighbors.length === 0) {
        const any = edgeNeighbors(everyIndex, tile, e);
        if (any && any.length > 0) {
          skipped.plain++;
        } else {
          skipped.border++;
        }
        continue;
      }
      // The coarser side stitches the edge; so does the east or north tile
      // of a pair at one level.
      if (neighbors.some((n) => n.level < tile.level)) {
        continue;
      }
      if (neighbors.some((n) => n.level === tile.level)) {
        if (neighbors.length !== 1 || (e !== EAST && e !== NORTH)) {
          continue;
        }
      }
      if (neighbors.some((n) => exclude.has(n))) {
        skipped.morph++;
        continue;
      }
      if (!coversEdge(tile, e, neighbors)) {
        skipped.cover++;
        continue;
      }
      edges.push({
        key: `${tileKey(tile)}:${e}>${neighbors.map(tileKey).join(",")}`,
        tile,
        edge: e,
        neighbors,
      });
    }
  }
  return { edges, skipped };
}

/**
 * One planned edge's stitch: its tile's edge polyline zipped to the run of
 * its neighbors', each vertex placed from its own tile (`seamVertex`), with
 * the triangles whose vertices coincide dropped. Undefined where the
 * polylines don't cover the edge after all (the edge keeps its skirt).
 */
export function stitchEdge<T extends SeamTile>(
  plan: PlannedEdge<T>,
  at: SeamPositions<T> = new SeamPositions<T>(),
): SeamRef<T>[] | undefined {
  const own = side(plan.tile, plan.edge);
  if (own.along.length < 2) {
    return undefined;
  }
  const theirs = neighborSide(own, plan.neighbors, plan.edge);
  if (!theirs) {
    return undefined;
  }
  return nonDegenerate(zip(own, theirs), at);
}

/**
 * The stitches that close a drawn set of terrain tiles' seams with no
 * skirts, all at once on this thread: `planSeams`, each edge's
 * `stitchEdge`, and the corner patches where seams end (`cornerPatches`).
 * The engine builds the same per edge in a worker (streaming/tileSeams.ts).
 */
export function buildSeams<T extends SeamTile>(
  drawn: Iterable<T>,
  exclude: ReadonlySet<T> = new Set(),
): SeamSet<T> {
  const plan = planSeams(drawn, exclude);
  const skipped = { ...plan.skipped };
  const at = new SeamPositions<T>();
  const seams: Seam<T>[] = [];
  const closed = new Map<T, [boolean, boolean, boolean, boolean]>();
  const close = (t: T, e: number) => {
    let c = closed.get(t);
    if (!c) {
      c = [false, false, false, false];
      closed.set(t, c);
    }
    c[e] = true;
  };
  for (const edge of plan.edges) {
    const triangles = stitchEdge(edge, at);
    if (!triangles) {
      skipped.cover++;
      continue;
    }
    close(edge.tile, edge.edge);
    for (const n of edge.neighbors) {
      close(n, OPPOSITE[edge.edge]!);
    }
    if (triangles.length > 0) {
      seams.push({
        key: edge.key,
        kind: "edge",
        tiles: [edge.tile, ...edge.neighbors],
        triangles,
      });
    }
  }
  const { patches, open } = cornerPatches(seams, at);
  seams.push(...patches);
  return { seams, closed, skipped, openCorners: open };
}

/**
 * Closes the slivers where seams end at a shared corner: the edges between
 * two tiles' vertices at one point that only one seam triangle uses form a
 * cycle around the point, fanned into triangles. A cycle that doesn't close
 * (the drawn set's border) stays open.
 */
function cornerPatches<T extends SeamTile>(
  seams: readonly Seam<T>[],
  at: SeamPositions<T>,
): { patches: Seam<T>[]; open: number } {
  const uses = new Map<string, number>();
  const ends = new Map<string, [SeamRef<T>, SeamRef<T>]>();
  for (const seam of seams) {
    const t = seam.triangles;
    for (let k = 0; k < t.length; k += 3) {
      for (let s = 0; s < 3; s++) {
        const a = t[k + s]!;
        const b = t[k + ((s + 1) % 3)]!;
        const key = edgeKey(at.key(a), at.key(b));
        uses.set(key, (uses.get(key) ?? 0) + 1);
        if (pointKey(a) === pointKey(b)) {
          ends.set(key, [a, b]);
        }
      }
    }
  }
  // Open end edges, by the point they sit at.
  const byPoint = new Map<string, [SeamRef<T>, SeamRef<T>][]>();
  for (const [key, pair] of ends) {
    if (uses.get(key) !== 1) {
      continue;
    }
    const point = pointKey(pair[0]);
    let list = byPoint.get(point);
    if (!list) {
      list = [];
      byPoint.set(point, list);
    }
    list.push(pair);
  }
  const patches: Seam<T>[] = [];
  let open = 0;
  for (const [point, pairs] of byPoint) {
    const cycle = walkCycle(pairs, at);
    if (!cycle) {
      open++;
      continue;
    }
    const triangles: SeamRef<T>[] = [];
    for (let k = 1; k + 1 < cycle.length; k++) {
      triangles.push(cycle[0]!, cycle[k]!, cycle[k + 1]!);
    }
    const kept = nonDegenerate(triangles, at);
    if (kept.length === 0) {
      continue;
    }
    const tileSet = [...new Set(cycle.map((r) => r.tile))];
    patches.push({
      key: `corner:${point}:${tileSet.map(tileKey).sort().join(",")}`,
      kind: "corner",
      tiles: tileSet,
      triangles: kept,
    });
  }
  return { patches, open };
}

/** The one cycle `pairs` form, in order; undefined if they form anything else. */
function walkCycle<T extends SeamTile>(
  pairs: readonly [SeamRef<T>, SeamRef<T>][],
  at: SeamPositions<T>,
): SeamRef<T>[] | undefined {
  if (pairs.length < 3) {
    return undefined;
  }
  const next = new Map<string, SeamRef<T>[]>();
  const add = (a: SeamRef<T>, b: SeamRef<T>) => {
    const key = at.key(a);
    const list = next.get(key) ?? [];
    list.push(b);
    next.set(key, list);
  };
  for (const [a, b] of pairs) {
    add(a, b);
    add(b, a);
  }
  for (const list of next.values()) {
    if (list.length !== 2) {
      return undefined;
    }
  }
  const start = pairs[0]![0];
  const cycle: SeamRef<T>[] = [start];
  let previous = "";
  let current = start;
  for (let steps = 0; steps < pairs.length; steps++) {
    const options = next.get(at.key(current))!;
    const step = at.key(options[0]!) !== previous ? options[0]! : options[1]!;
    previous = at.key(current);
    current = step;
    if (at.key(current) === at.key(start)) {
      return cycle.length === pairs.length ? cycle : undefined;
    }
    cycle.push(current);
  }
  return undefined;
}

/**
 * The tile whose draw holds a stitch triangle: the finest of the tiles its
 * vertices come from, so every vertex's offset from that tile's center is
 * within `SEAM_HEADROOM` radii of its own tile's grid.
 */
export function holderOf<T extends SeamTile>(
  triangle: readonly SeamRef<T>[],
): T {
  let best = triangle[0]!.tile;
  for (const r of triangle) {
    if (r.tile.level > best.level) {
      best = r.tile;
    }
  }
  return best;
}

// The worker's side (streaming/tileSeams.ts posts it): each planned edge, and
// each corner where seams end, is built on its own from the few vertices it
// joins, so a change of the drawn set builds only the seams it adds.

/** The worker's request type for stitches (`runStitchJob`). */
export const TERRAIN_STITCH_JOB = "terrainStitch";

/** One tile as a stitch job reads it: how it places vertices, and the few it joins. */
export interface StitchTile {
  /** Its address (`level/x/y`). */
  key: string;
  level: number;
  x: number;
  y: number;
  rect: Rectangle;
  minimumHeight: number;
  maximumHeight: number;
  grid: number;
  center: [number, number, number];
  /** The vertices the job reads: their indices in the tile's heights, and their quantized u, v and h. */
  vertex: Uint32Array;
  u: Uint16Array;
  v: Uint16Array;
  h: Uint16Array;
}

/** One stitch to build. */
export interface StitchRequest {
  key: string;
  /** "edge": `tiles[0]`'s `edge` against the rest; "corner": `cycle` fanned. */
  kind: "edge" | "corner";
  tiles: StitchTile[];
  edge?: number;
  /** A corner's cycle, in order: per vertex, its tile (an index in `tiles`) and its index in that tile's heights. */
  cycle?: Uint32Array;
}

/** A stitch job's payload: its stitches, and the height attribute the tiles carry. */
export interface StitchPayload {
  requests: StitchRequest[];
  heightNormal?: true | "profile";
}

/** A stitch's triangles held by one tile: a mesh at that tile's whole-meter center. */
export interface StitchPiece {
  /** The holding tile (`holderOf`), by address. */
  holder: string;
  positions: Float32Array;
  normals: Float32Array;
  /** In the holder's rectangle, so its imagery covers the piece. */
  uvs: Float32Array;
  /** `h·n̂` or `(n̂, h)` per vertex, as the tiles carry (`StitchPayload.heightNormal`). */
  extra?: Float32Array;
  indices: Uint32Array;
}

/** A vertex of a tile, by address and its index in the tile's heights. */
export type StitchVertex = [tile: string, vertex: number];

/**
 * A triangle edge between two vertices at one ground point: where seams
 * meet, and where a corner patch closes the sliver between them.
 */
export interface PointEdge {
  a: StitchVertex;
  b: StitchVertex;
  /** Their positions (keys of the float64 values): equal ones are one point. */
  aAt: string;
  bAt: string;
  /** The ground point (`groundKey`). */
  point: string;
}

/** One stitch built. */
export interface StitchReply {
  key: string;
  /** False: the polylines didn't cover the edge after all, and it keeps its skirts. */
  ok: boolean;
  pieces: StitchPiece[];
  /** Its triangle edges at one ground point (`PointEdge`), once per use. */
  points: PointEdge[];
}

/** A stitch job's result. */
export interface StitchJobResult {
  replies: StitchReply[];
  /** The worker's time on it, ms. */
  ms: number;
}

/** A tile's address, as stitch jobs name it (`level/x/y`). */
export function seamAddress(t: {
  level: number;
  x: number;
  y: number;
}): string {
  return `${t.level}/${t.x}/${t.y}`;
}

/** A tile's vertices on `edge`, sorted along it: as its decode listed them, or found. */
export function edgeVertices(t: SeamTile, edge: number): ArrayLike<number> {
  return (
    t.seam?.edges?.[edge] ??
    edgePolylines(t.heights!, t.rectangle)[edge]!.vertex
  );
}

/** A watertight tile as a stitch job reads it: `vertices` of it, with their u, v and h. */
export function stitchTile(
  t: SeamTile,
  vertices: ArrayLike<number>,
): StitchTile {
  const heights = t.heights!;
  const n = vertices.length;
  const vertex = new Uint32Array(n);
  const u = new Uint16Array(n);
  const v = new Uint16Array(n);
  const h = new Uint16Array(n);
  for (let k = 0; k < n; k++) {
    const i = vertices[k]!;
    vertex[k] = i;
    u[k] = heights.u[i]!;
    v[k] = heights.v[i]!;
    h[k] = heights.h[i]!;
  }
  const seam = t.seam!;
  return {
    key: seamAddress(t),
    level: t.level,
    x: t.x,
    y: t.y,
    rect: t.rectangle,
    minimumHeight: heights.minimumHeight,
    maximumHeight: heights.maximumHeight,
    grid: seam.grid,
    center: [seam.center[0], seam.center[1], seam.center[2]],
    vertex,
    u,
    v,
    h,
  };
}

/** A planned edge's stitch, as a job builds it: its tile's edge and its neighbors' facing ones. */
export function edgeRequest<T extends SeamTile>(
  key: string,
  edge: PlannedEdge<T>,
): StitchRequest {
  const facing = OPPOSITE[edge.edge]!;
  return {
    key,
    kind: "edge",
    edge: edge.edge,
    tiles: [
      stitchTile(edge.tile, edgeVertices(edge.tile, edge.edge)),
      ...edge.neighbors.map((n) => stitchTile(n, edgeVertices(n, facing))),
    ],
  };
}

/** A corner patch, as a job builds it: its cycle's vertices, with their tiles (`tileOf`, by address). */
export function cornerRequest(
  key: string,
  cycle: readonly StitchVertex[],
  tileOf: (address: string) => SeamTile,
): StitchRequest {
  const order: string[] = [];
  const vertices = new Map<string, number[]>();
  for (const [t, i] of cycle) {
    let list = vertices.get(t);
    if (!list) {
      list = [];
      vertices.set(t, list);
      order.push(t);
    }
    if (!list.includes(i)) {
      list.push(i);
    }
  }
  const flat = new Uint32Array(cycle.length * 2);
  cycle.forEach(([t, i], k) => {
    flat[k * 2] = order.indexOf(t);
    flat[k * 2 + 1] = i;
  });
  return {
    key,
    kind: "corner",
    tiles: order.map((t) => stitchTile(tileOf(t), vertices.get(t)!)),
    cycle: flat,
  };
}

/** A tile of a stitch job, with heights of only the vertices the job reads. */
interface JobTile extends SeamTile {
  data: StitchTile;
}

function jobTile(data: StitchTile): JobTile {
  return {
    level: data.level,
    x: data.x,
    y: data.y,
    rectangle: data.rect,
    heights: {
      u: data.u,
      v: data.v,
      h: data.h,
      triangles: new Uint32Array(0),
      minimumHeight: data.minimumHeight,
      maximumHeight: data.maximumHeight,
    },
    seam: { center: data.center, grid: data.grid },
    data,
  };
}

/** The ref's vertex as its own tile numbers it. */
function vertexOf(r: SeamRef<JobTile>): StitchVertex {
  return [r.tile.data.key, r.tile.data.vertex[r.vertex]!];
}

/** Bytes one stitch vertex takes on the GPU: position, normal, uv and `(n̂, h)`. */
export const STITCH_VERTEX_BYTES = 12 + 12 + 8 + 16;

/**
 * A stitch's triangles as meshes, one per holding tile (`holderOf`), each at
 * that tile's whole-meter center: every vertex placed by `seamVertex` from
 * its own tile, as that tile's decode placed it, so its float32 offset and
 * `(n̂, h)` are the same bits.
 */
function piecesOf(
  triangles: readonly SeamRef<JobTile>[],
  heightNormal: true | "profile" | undefined,
): StitchPiece[] {
  const groups = new Map<JobTile, SeamRef<JobTile>[]>();
  for (let k = 0; k + 2 < triangles.length; k += 3) {
    const triangle = triangles.slice(k, k + 3);
    const holder = holderOf(triangle);
    let list = groups.get(holder);
    if (!list) {
      list = [];
      groups.set(holder, list);
    }
    list.push(...triangle);
  }
  const pieces: StitchPiece[] = [];
  const p = new Float64Array(3);
  const up = new Float64Array(3);
  const profile = heightNormal === "profile";
  for (const [holder, refs] of groups) {
    const center = holder.data.center;
    const r = holder.data.rect;
    const index = new Map<JobTile, Map<number, number>>();
    const unique: SeamRef<JobTile>[] = [];
    const indices = new Uint32Array(refs.length);
    refs.forEach((ref, k) => {
      let byTile = index.get(ref.tile);
      if (!byTile) {
        byTile = new Map();
        index.set(ref.tile, byTile);
      }
      let i = byTile.get(ref.vertex);
      if (i === undefined) {
        i = unique.length;
        unique.push(ref);
        byTile.set(ref.vertex, i);
      }
      indices[k] = i;
    });
    const n = unique.length;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    const extra = heightNormal
      ? new Float32Array(n * (profile ? 4 : 3))
      : undefined;
    unique.forEach((ref, i) => {
      const t = ref.tile;
      const h = seamVertex(
        t.heights!,
        t.rectangle,
        ref.vertex,
        t.data.grid,
        p,
        up,
      );
      for (let c = 0; c < 3; c++) {
        positions[i * 3 + c] = p[c]! - center[c]!;
      }
      normals.set(up, i * 3);
      const [lon, lat] = seamLocation(t.heights!, t.rectangle, ref.vertex);
      uvs[i * 2] = (lon - r.west) / (r.east - r.west);
      uvs[i * 2 + 1] = (lat - r.south) / (r.north - r.south);
      if (extra && profile) {
        extra[i * 4] = up[0]!;
        extra[i * 4 + 1] = up[1]!;
        extra[i * 4 + 2] = up[2]!;
        extra[i * 4 + 3] = h;
      } else if (extra) {
        extra[i * 3] = h * up[0]!;
        extra[i * 3 + 1] = h * up[1]!;
        extra[i * 3 + 2] = h * up[2]!;
      }
    });
    pieces.push({
      holder: holder.data.key,
      positions,
      normals,
      uvs,
      ...(extra ? { extra } : {}),
      indices,
    });
  }
  return pieces;
}

/** The triangles' edges between two vertices at one ground point. */
function pointEdges(
  triangles: readonly SeamRef<JobTile>[],
  at: SeamPositions<JobTile>,
): PointEdge[] {
  const out: PointEdge[] = [];
  for (let k = 0; k + 2 < triangles.length; k += 3) {
    for (let s = 0; s < 3; s++) {
      const a = triangles[k + s]!;
      const b = triangles[k + ((s + 1) % 3)]!;
      const point = pointKey(a);
      if (point === pointKey(b)) {
        out.push({
          a: vertexOf(a),
          b: vertexOf(b),
          aAt: at.key(a),
          bAt: at.key(b),
          point,
        });
      }
    }
  }
  return out;
}

function runStitch(
  request: StitchRequest,
  heightNormal: true | "profile" | undefined,
): StitchReply {
  const tiles = request.tiles.map(jobTile);
  const at = new SeamPositions<JobTile>();
  let triangles: SeamRef<JobTile>[] | undefined;
  if (request.kind === "edge") {
    triangles =
      tiles.length >= 2 && request.edge !== undefined
        ? stitchEdge(
            {
              key: request.key,
              tile: tiles[0]!,
              edge: request.edge,
              neighbors: tiles.slice(1),
            },
            at,
          )
        : undefined;
  } else {
    const cycle = request.cycle ?? new Uint32Array(0);
    const refs: SeamRef<JobTile>[] = [];
    for (let k = 0; k + 1 < cycle.length; k += 2) {
      const tile = tiles[Math.min(cycle[k]!, tiles.length - 1)];
      const vertex = tile?.data.vertex.indexOf(cycle[k + 1]!) ?? -1;
      if (!tile || vertex < 0) {
        return { key: request.key, ok: false, pieces: [], points: [] };
      }
      refs.push({ tile, vertex });
    }
    const fan: SeamRef<JobTile>[] = [];
    for (let k = 1; k + 1 < refs.length; k++) {
      fan.push(refs[0]!, refs[k]!, refs[k + 1]!);
    }
    triangles = nonDegenerate(fan, at);
  }
  if (!triangles) {
    return { key: request.key, ok: false, pieces: [], points: [] };
  }
  return {
    key: request.key,
    ok: true,
    pieces: piecesOf(triangles, heightNormal),
    points: request.kind === "edge" ? pointEdges(triangles, at) : [],
  };
}

/**
 * Builds a stitch job's stitches (the worker's `TERRAIN_STITCH_JOB`; on the
 * page where there is no worker): each on its own, from its tiles' few
 * vertices.
 */
export function runStitchJob(payload: StitchPayload): StitchJobResult {
  const start = performance.now();
  const replies = payload.requests.map((r) =>
    runStitch(r, payload.heightNormal),
  );
  return { replies, ms: performance.now() - start };
}

/** What a stitch job's result hands over rather than copies. */
export function stitchTransfer(result: StitchJobResult): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const reply of result.replies) {
    for (const piece of reply.pieces) {
      out.push(
        piece.positions.buffer as ArrayBuffer,
        piece.normals.buffer as ArrayBuffer,
        piece.uvs.buffer as ArrayBuffer,
        piece.indices.buffer as ArrayBuffer,
      );
      if (piece.extra) {
        out.push(piece.extra.buffer as ArrayBuffer);
      }
    }
  }
  return out;
}

/** What a stitch job's payload hands over rather than copies. */
export function stitchPayloadTransfer(payload: StitchPayload): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const request of payload.requests) {
    for (const t of request.tiles) {
      out.push(
        t.vertex.buffer as ArrayBuffer,
        t.u.buffer as ArrayBuffer,
        t.v.buffer as ArrayBuffer,
        t.h.buffer as ArrayBuffer,
      );
    }
    if (request.cycle) {
      out.push(request.cycle.buffer as ArrayBuffer);
    }
  }
  return out;
}

/** The attribute a stitch piece's `extra` goes in (`StitchPayload.heightNormal`). */
export function stitchAttribute(heightNormal: true | "profile"): string {
  return heightNormal === "profile"
    ? HEIGHT_PROFILE_ATTRIBUTE
    : HEIGHT_NORMAL_ATTRIBUTE;
}

/**
 * The one cycle the open point edges at a ground point form, in order, as
 * vertices; undefined if they form anything else (the drawn set's border).
 * The page's twin of `walkCycle`, on what the worker returned.
 */
export function cornerCycle(
  edges: readonly PointEdge[],
): StitchVertex[] | undefined {
  if (edges.length < 3) {
    return undefined;
  }
  const next = new Map<string, { at: string; v: StitchVertex }[]>();
  const add = (from: string, at: string, v: StitchVertex) => {
    const list = next.get(from) ?? [];
    list.push({ at, v });
    next.set(from, list);
  };
  for (const e of edges) {
    add(e.aAt, e.bAt, e.b);
    add(e.bAt, e.aAt, e.a);
  }
  for (const list of next.values()) {
    if (list.length !== 2) {
      return undefined;
    }
  }
  const start = { at: edges[0]!.aAt, v: edges[0]!.a };
  const cycle: StitchVertex[] = [start.v];
  let previous = "";
  let current = start;
  for (let steps = 0; steps < edges.length; steps++) {
    const options = next.get(current.at)!;
    const step = options[0]!.at !== previous ? options[0]! : options[1]!;
    previous = current.at;
    current = step;
    if (current.at === start.at) {
      return cycle.length === edges.length ? cycle : undefined;
    }
    cycle.push(current.v);
  }
  return undefined;
}

/** Keys of an edge between two positions, either way round. */
export function pointEdgeKey(e: PointEdge): string {
  return edgeKey(e.aAt, e.bAt);
}
