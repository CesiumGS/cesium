// What lies across each edge of a drawn terrain tile (CS-1292, a spike): the
// lookup the candidates for closing terrain cracks started from, and their
// pure parts. The owner chose watertight seams (CS-1293's C): its planner
// (terrainSeams.ts `planSeams`) finds each drawn tile's neighbors here. The
// two candidates below aren't drawn by the engine;
// docs/design/terrain-cracks-spike.md has their measurements, made with an
// engine path that isn't merged (commit aeee7de201).
//
// A tile is decoded without knowing its neighbors, so every edge hangs a
// skirt five times its level's geometric error deep (TerrainSource.ts), until
// a stitch closes the edge and the vertex stage takes it away
// (streaming/tileSeams.ts). Most of that curtain fills no crack, and under a
// vertical exaggeration it hangs ten times as deep, just inside a steep wall,
// where it casts shadow bands (CS-166). Both candidates find each drawn tile's drawn neighbors across
// each edge by quadtree address, when the drawn set changes.
//
// - Gap-sized skirts: an edge's skirt hangs only as deep as the largest drop
//   from the tile's edge polyline to its neighbors' (exact at their
//   vertices, as both are polylines), plus the heights' quantization
//   (`edgeGap`, `gapDepth`). An edge with no known neighbor keeps its decoded
//   depth. `packSkirtRaise` is the per-draw encoding the spike measured.
// - Zipper strips: no skirts; a strip joins the two edge polylines vertex to
//   vertex where they differ (Ulrich's ribbon, kept to the crack):
//   `zipperStrip`, built once per crack (`ownsStrip`).

import { Ellipsoid } from "../math/ellipsoid.ts";
import type { Rectangle, TerrainHeights } from "./quantizedMesh.ts";

/** Edges in the order skirts are hung: west, south, east, north. */
export const WEST = 0;
export const SOUTH = 1;
export const EAST = 2;
export const NORTH = 3;

/** The edge across from each edge. */
const OPPOSITE = [EAST, NORTH, WEST, SOUTH] as const;

/** What the lookup reads of a terrain tile: its quadtree address and surface. */
export interface CrackTile {
  level: number;
  x: number;
  /** Rows from the south (TMS). */
  y: number;
  rectangle: Rectangle;
  /** Its surface; undefined where none is resident (its edges are unknown). */
  heights?: TerrainHeights;
}

/** A tile's edge as a polyline: `along` sorted (radians), `height` meters. */
export interface EdgePolyline {
  /** Latitude on the west and east edges, longitude on the south and north. */
  along: Float64Array;
  height: Float64Array;
  /** The vertices' indices in the tile's heights. */
  vertex: Uint32Array;
}

const QUANTIZED_MAX = 32767;

const polylineCache = new WeakMap<TerrainHeights, EdgePolyline[]>();

/**
 * The tile's four edge polylines (west, south, east, north) from its
 * quantized surface: the vertices on each side of its rectangle, sorted
 * along it. Kept with the heights.
 */
export function edgePolylines(
  heights: TerrainHeights,
  rect: Rectangle,
): EdgePolyline[] {
  const cached = polylineCache.get(heights);
  if (cached) {
    return cached;
  }
  const { u, v, h, minimumHeight, maximumHeight } = heights;
  const range = maximumHeight - minimumHeight;
  const sides: number[][] = [[], [], [], []];
  for (let i = 0; i < u.length; i++) {
    if (u[i] === 0) {
      sides[WEST]!.push(i);
    }
    if (v[i] === 0) {
      sides[SOUTH]!.push(i);
    }
    if (u[i] === QUANTIZED_MAX) {
      sides[EAST]!.push(i);
    }
    if (v[i] === QUANTIZED_MAX) {
      sides[NORTH]!.push(i);
    }
  }
  const polylines = sides.map((side, e) => {
    const byLatitude = e === WEST || e === EAST;
    const key = byLatitude ? v : u;
    side.sort((a, b) => key[a]! - key[b]!);
    const along = new Float64Array(side.length);
    const height = new Float64Array(side.length);
    side.forEach((i, k) => {
      const t = key[i]! / QUANTIZED_MAX;
      along[k] = byLatitude
        ? rect.south + t * (rect.north - rect.south)
        : rect.west + t * (rect.east - rect.west);
      height[k] = minimumHeight + (h[i]! / QUANTIZED_MAX) * range;
    });
    return { along, height, vertex: Uint32Array.from(side) };
  });
  polylineCache.set(heights, polylines);
  return polylines;
}

/** The polyline's height at `t` (clamped to its ends). */
export function heightAt(p: EdgePolyline, t: number): number {
  const { along, height } = p;
  const n = along.length;
  if (n === 0) {
    return NaN;
  }
  if (t <= along[0]!) {
    return height[0]!;
  }
  if (t >= along[n - 1]!) {
    return height[n - 1]!;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid]! <= t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const span = along[hi]! - along[lo]!;
  const f = span > 0 ? (t - along[lo]!) / span : 0;
  return height[lo]! + f * (height[hi]! - height[lo]!);
}

/** Where two polylines overlap along their edge, or undefined if they don't. */
export function overlap(
  a: EdgePolyline,
  b: EdgePolyline,
): [number, number] | undefined {
  if (a.along.length < 2 || b.along.length < 2) {
    return undefined;
  }
  const lo = Math.max(a.along[0]!, b.along[0]!);
  const hi = Math.min(
    a.along[a.along.length - 1]!,
    b.along[b.along.length - 1]!,
  );
  return hi > lo ? [lo, hi] : undefined;
}

/**
 * The largest drop from `a` down to `b` where they overlap (negative where
 * `a` lies wholly below): exact, as both are linear between their vertices.
 * Undefined where they don't overlap.
 */
export function edgeDrop(a: EdgePolyline, b: EdgePolyline): number | undefined {
  const span = overlap(a, b);
  if (!span) {
    return undefined;
  }
  const [lo, hi] = span;
  let drop = -Infinity;
  const at = (t: number) => {
    drop = Math.max(drop, heightAt(a, t) - heightAt(b, t));
  };
  at(lo);
  at(hi);
  for (const p of [a, b]) {
    for (let k = 0; k < p.along.length; k++) {
      const t = p.along[k]!;
      if (t > lo && t < hi) {
        at(t);
      }
    }
  }
  return drop;
}

/** A quadtree address's key in a `DrawnIndex`. */
export function addressKey(level: number, x: number, y: number): string {
  return `${level}/${x}/${y}`;
}

/** The drawn tiles by address, and the addresses with a drawn tile below. */
export interface DrawnIndex<T extends CrackTile> {
  tiles: Map<string, T>;
  /** Strict ancestors of drawn tiles: where a finer neighbor may lie. */
  below: Set<string>;
}

/** Indexes the drawn tiles for `edgeNeighbors`. */
export function indexDrawn<T extends CrackTile>(
  drawn: Iterable<T>,
): DrawnIndex<T> {
  const tiles = new Map<string, T>();
  const below = new Set<string>();
  for (const tile of drawn) {
    tiles.set(addressKey(tile.level, tile.x, tile.y), tile);
    let { level, x, y } = tile;
    while (level > 0) {
      level--;
      x >>= 1;
      y >>= 1;
      const key = addressKey(level, x, y);
      if (below.has(key)) {
        break;
      }
      below.add(key);
    }
  }
  return { tiles, below };
}

/**
 * The drawn tiles across `edge` of `tile`, at any level: coarser ones that
 * contain the neighbor at its level, that neighbor, and finer ones along the
 * shared side. Undefined across a pole (there is no neighbor). Geographic
 * tiling: two columns at level 0, wrapping in longitude.
 */
export function edgeNeighbors<T extends CrackTile>(
  index: DrawnIndex<T>,
  tile: CrackTile,
  edge: number,
): T[] | undefined {
  const { level, x, y } = tile;
  const columns = 2 ** (level + 1);
  const rows = 2 ** level;
  let nx = x;
  let ny = y;
  if (edge === WEST) {
    nx = (x - 1 + columns) % columns;
  } else if (edge === EAST) {
    nx = (x + 1) % columns;
  } else if (edge === SOUTH) {
    ny = y - 1;
  } else {
    ny = y + 1;
  }
  if (ny < 0 || ny >= rows) {
    return undefined;
  }
  const found: T[] = [];
  // Coarser: the neighbor's ancestors, up to where they are the tile's too.
  for (let k = 1; k <= level; k++) {
    const ax = nx >> k;
    const ay = ny >> k;
    if (ax === x >> k && ay === y >> k) {
      break;
    }
    const coarse = index.tiles.get(addressKey(level - k, ax, ay));
    if (coarse) {
      found.push(coarse);
    }
  }
  const same = index.tiles.get(addressKey(level, nx, ny));
  if (same) {
    found.push(same);
  }
  // Finer: the neighbor's children on the side that faces the tile, where
  // some drawn tile lies below. Bounded by the drawn set.
  const facing = OPPOSITE[edge]!;
  const stack: [number, number, number][] = [];
  if (index.below.has(addressKey(level, nx, ny))) {
    stack.push([level, nx, ny]);
  }
  while (stack.length > 0) {
    const [l, ax, ay] = stack.pop()!;
    for (let i = 0; i < 2; i++) {
      const cx =
        facing === WEST ? 2 * ax : facing === EAST ? 2 * ax + 1 : 2 * ax + i;
      const cy =
        facing === SOUTH ? 2 * ay : facing === NORTH ? 2 * ay + 1 : 2 * ay + i;
      const key = addressKey(l + 1, cx, cy);
      const fine = index.tiles.get(key);
      if (fine) {
        found.push(fine);
      }
      if (index.below.has(key)) {
        stack.push([l + 1, cx, cy]);
      }
    }
  }
  return found;
}

/** What one edge of a drawn tile meets. */
export interface EdgeGap {
  /**
   * "matched": the neighbors' polylines are this edge's within the heights'
   * quantization; "gap": they differ, by `drop` at most; "unknown": no
   * neighbor across it is known (a pole, the drawn set's edge, a neighbor
   * without heights, or neighbors that don't cover the edge).
   */
  kind: "matched" | "gap" | "unknown";
  /** The largest drop from this edge down to a neighbor's, meters (0 for unknown). */
  drop: number;
  /** The heights' quantization across the edge, meters: the gap's margin. */
  margin: number;
  /** The neighbors whose edges meet it (empty for unknown). */
  neighbors: CrackTile[];
}

/** Below this, an along-edge span is a point (radians). */
const ALONG_EPSILON = 1e-12;

/** One quantization step of a tile's heights, meters. */
function quantum(heights: TerrainHeights): number {
  return (heights.maximumHeight - heights.minimumHeight) / QUANTIZED_MAX;
}

/** What edge `edge` of `tile` meets among the drawn tiles. */
export function edgeGap<T extends CrackTile>(
  index: DrawnIndex<T>,
  tile: CrackTile,
  edge: number,
): EdgeGap {
  const unknown: EdgeGap = {
    kind: "unknown",
    drop: 0,
    margin: 0,
    neighbors: [],
  };
  if (!tile.heights) {
    return unknown;
  }
  const own = edgePolylines(tile.heights, tile.rectangle)[edge]!;
  const neighbors = edgeNeighbors(index, tile, edge);
  if (!neighbors || neighbors.length === 0 || own.along.length < 2) {
    return unknown;
  }
  let drop = -Infinity;
  let margin = 0;
  const spans: [number, number][] = [];
  const meeting: CrackTile[] = [];
  for (const n of neighbors) {
    if (!n.heights) {
      return unknown;
    }
    const theirs = edgePolylines(n.heights, n.rectangle)[OPPOSITE[edge]!]!;
    const span = overlap(own, theirs);
    if (!span) {
      continue;
    }
    drop = Math.max(drop, edgeDrop(own, theirs)!);
    margin = Math.max(margin, quantum(tile.heights) + quantum(n.heights));
    spans.push(span);
    meeting.push(n);
  }
  // The neighbors must cover the edge, or a crack may lie where none is drawn.
  spans.sort((a, b) => a[0] - b[0]);
  let reach = own.along[0]!;
  for (const [lo, hi] of spans) {
    if (lo > reach + ALONG_EPSILON) {
      return unknown;
    }
    reach = Math.max(reach, hi);
  }
  if (reach < own.along[own.along.length - 1]! - ALONG_EPSILON) {
    return unknown;
  }
  return {
    kind: drop <= margin ? "matched" : "gap",
    drop: Math.max(drop, 0),
    margin,
    neighbors: meeting,
  };
}

/** Extra depth below a sized skirt, meters: rasterization's slack. */
export const GAP_SLACK = 0.01;

/**
 * The skirt depth gap-sized skirts give an edge, meters: the largest drop plus the
 * margin and slack (a matched edge's is that small margin); undefined keeps the
 * decoded depth.
 */
export function gapDepth(gap: EdgeGap): number | undefined {
  return gap.kind === "unknown" ? undefined : gap.drop + gap.margin + GAP_SLACK;
}

/** The most a skirt rises in `skirtScale` units (a byte of 128ths). */
const MAX_RISE = 255 / 128;

/**
 * The draw record's skirt words for a tile whose edges were decoded `baked`
 * meters deep and should hang `depth` meters (undefined: as decoded): each
 * edge's rise, a byte of 128ths of the scale, the largest decoded depth.
 * Rises round down, so a skirt never hangs shallower than asked: up to
 * 1/128 of the scale deeper (about 0.18 m at level 14, 0.7 m at level 12,
 * before a curvilinear map lifts it). A depth of 0 on an edge decoded at the
 * scale, or at a power-of-two fraction of it down to 1/128 (an upsampled
 * tile's edge up to seven levels below its data tile's), is exact; a
 * smaller fraction rounds to no rise. A scale of 0: the decoded depths.
 */
export function packSkirtRaise(
  baked: readonly number[],
  depth: readonly (number | undefined)[],
): { raise: number; scale: number } {
  const scale = Math.max(...baked);
  if (!(scale > 0)) {
    return { raise: 0, scale: 0 };
  }
  let raise = 0;
  for (let e = 0; e < 4; e++) {
    const d = depth[e];
    const rise = d === undefined ? 0 : Math.max(baked[e]! - Math.max(d, 0), 0);
    const q = Math.min(Math.floor((rise / scale) * 128 + 1e-9), 255);
    raise |= q << (8 * e);
  }
  raise >>>= 0;
  return raise === 0 ? { raise: 0, scale: 0 } : { raise, scale };
}

/** Each edge's rise in meters from the record's words (the vertex stage's reading). */
export function unpackSkirtRaise(raise: number, scale: number): number[] {
  return [0, 1, 2, 3].map(
    (e) => Math.min(((raise >>> (8 * e)) & 255) / 128, MAX_RISE) * scale,
  );
}

/**
 * A zipper strip: the triangles joining one tile's edge polyline to a
 * neighbor's where they overlap, vertex to vertex, Earth-fixed.
 */
export interface ZipperStrip {
  /** Earth-fixed positions, meters, three per vertex. */
  positions: Float64Array;
  /** Heights, meters, one per vertex (a curvilinear map lifts them). */
  heights: Float64Array;
  /** Along the edge, radians, one per vertex (the owner's uv follows). */
  along: Float64Array;
  /** Triangle indices, three per triangle. */
  indices: Uint32Array;
}

/**
 * Whether `tile` builds the strip across `edge` to `neighbor`: the finer
 * tile does; between tiles of one level, the one whose edge is east or
 * north. So each crack is filled once.
 */
export function ownsStrip(
  tile: CrackTile,
  edge: number,
  neighbor: CrackTile,
): boolean {
  if (tile.level !== neighbor.level) {
    return tile.level > neighbor.level;
  }
  return edge === EAST || edge === NORTH;
}

const scratchCarto = { longitude: 0, latitude: 0, height: 0 };
const scratchPoint = new Float64Array(3);

/**
 * The strip joining `a` (the owner's edge `edge`) to `b` (a neighbor's
 * opposite edge) where they overlap: both polylines cut to the overlap,
 * zipped in order along it. Undefined where they don't overlap. A strip's
 * triangles face away from the owner, as its skirt's do.
 */
export function zipperStrip(
  a: EdgePolyline,
  b: EdgePolyline,
  edge: number,
  rect: Rectangle,
  ellipsoid: Ellipsoid = Ellipsoid.WGS84,
): ZipperStrip | undefined {
  const span = overlap(a, b);
  if (!span) {
    return undefined;
  }
  const [lo, hi] = span;
  const cut = (p: EdgePolyline): number[] => {
    const at = [lo];
    for (let k = 0; k < p.along.length; k++) {
      const t = p.along[k]!;
      if (t > lo + ALONG_EPSILON && t < hi - ALONG_EPSILON) {
        at.push(t);
      }
    }
    at.push(hi);
    return at;
  };
  const ta = cut(a);
  const tb = cut(b);
  const count = ta.length + tb.length;
  const positions = new Float64Array(count * 3);
  const heights = new Float64Array(count);
  const along = new Float64Array(count);
  const byLatitude = edge === WEST || edge === EAST;
  // The edge's fixed coordinate: the owner's side of its rectangle.
  const fixed =
    edge === WEST
      ? rect.west
      : edge === EAST
        ? rect.east
        : edge === SOUTH
          ? rect.south
          : rect.north;
  const put = (i: number, t: number, h: number) => {
    scratchCarto.longitude = byLatitude ? fixed : t;
    scratchCarto.latitude = byLatitude ? t : fixed;
    scratchCarto.height = h;
    ellipsoid.cartographicToCartesian(scratchCarto, scratchPoint);
    positions.set(scratchPoint, i * 3);
    heights[i] = h;
    along[i] = t;
  };
  ta.forEach((t, k) => put(k, t, heightAt(a, t)));
  tb.forEach((t, k) => put(ta.length + k, t, heightAt(b, t)));
  // Zip: advance whichever side's next vertex comes first along the edge.
  const indices: number[] = [];
  // As the skirts: (a, b, a2) faces out on the west and north edges.
  const flip = edge === SOUTH || edge === EAST;
  const tri = (p: number, q: number, r: number) => {
    if (flip) {
      indices.push(p, r, q);
    } else {
      indices.push(p, q, r);
    }
  };
  let i = 0;
  let j = 0;
  const top = (k: number) => k;
  const bottom = (k: number) => ta.length + k;
  while (i < ta.length - 1 || j < tb.length - 1) {
    const advanceA =
      j >= tb.length - 1 || (i < ta.length - 1 && ta[i + 1]! <= tb[j + 1]!);
    if (advanceA) {
      tri(bottom(j), top(i), top(i + 1));
      i++;
    } else {
      tri(bottom(j), top(i), bottom(j + 1));
      j++;
    }
  }
  return { positions, heights, along, indices: Uint32Array.from(indices) };
}

/** Bytes one strip vertex takes on the GPU: position, normal, uv and `(n̂, h)`. */
export const STRIP_VERTEX_BYTES = 12 + 12 + 8 + 16;
