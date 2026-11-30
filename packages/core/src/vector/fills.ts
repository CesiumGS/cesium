// Fills: polygons with holes as triangles on the ellipsoid, and their
// outlines as stroke lines (docs/design/vector-drawing.md, sections 4.2 and
// 4.3; CS-261, V3). Pure functions of arrays, so they run in a worker as a
// job (`FILL_TRIANGULATE_JOB`, io/worker.ts) and in the tests as they are.
//
// `triangulatePolygon` is the one function that triangulates (earcut sits
// behind it, and nothing else imports it, so it can be swapped):
//
// 1. Rings are cleaned (the closing vertex, repeats, and a ring of fewer
//    than three distinct vertices go) and their longitudes unwrapped, so a
//    ring across the antimeridian is one continuous ring and no edge jumps
//    a half turn of longitude. Holes move to the outer ring's copy of the
//    world. A ring whose unwrapped longitude winds once round the Earth
//    encloses a pole.
// 2. Every edge is subdivided before triangulating, straight in longitude
//    and latitude (as GeoJSON reads a line, RFC 7946 section 3.1.1), into
//    pieces whose chords sag no more than the tolerance below the ellipsoid.
// 3. earcut triangulates the subdivided rings: in longitude and latitude, or
//    for a ring around a pole in the azimuthal plane tangent at that pole
//    (distance from the pole along the meridian, and longitude as the
//    angle), where the ring is an ordinary closed curve around the origin.
//    earcut inserts no vertex, so the fill's boundary is the subdivided
//    rings exactly.
// 4. Triangles are subdivided to the same tolerance, by splitting each into
//    four as often as its longest edge needs, so the fill follows the
//    ellipsoid and doesn't cut under it.
// 5. The vertices are placed in Earth-fixed meters (EPSG:4978), and each
//    triangle is wound to face outward.
//
// Chord tolerance. A triangle whose edges are no longer than `s` (as an
// angle at the center of the ellipsoid) lies below the surface by at most
// s² · R / 6, the equilateral case, where R is the ellipsoid's largest
// radius of curvature (a² / b: the pole's). So `s = sqrt(6 · tolerance / R)`.
// Neighboring triangles that split a different number of times leave a
// T-junction along their shared edge, a gap no wider than the tolerance.
//
// Every loop is bounded: a ring's edge splits at 65,536, a triangle's at
// 12 levels, and a polygon's triangles at `maxTriangles`, past which the
// subdivision stops short and the result says so (`truncated`).
import earcut from "earcut";
import { Ellipsoid } from "../math/ellipsoid.ts";
import { vec3 } from "../math/vec3.ts";
import type { StrokeLine } from "./StrokeSet.ts";

const DEG = Math.PI / 180;

/** Meters a fill may sag below the ellipsoid, by default. */
export const DEFAULT_CHORD_TOLERANCE = 100;
/** The most triangles one polygon is subdivided to, by default. */
export const DEFAULT_MAX_TRIANGLES = 1 << 20;
const MAX_EDGE_PIECES = 1 << 16;
const MAX_LEVELS = 12;

export interface FillOptions {
  /** The most a chord may sag below the ellipsoid, meters (default 100). */
  readonly chordTolerance?: number;
  /** The most triangles the polygon is subdivided to (default 2^20). */
  readonly maxTriangles?: number;
  readonly ellipsoid?: Ellipsoid;
}

/** Triangles on the ellipsoid. */
export interface FillMesh {
  /** x, y, z per vertex, Earth-fixed meters. */
  readonly positions: Float64Array;
  /** Three vertices a triangle, wound counterclockwise seen from outside. */
  readonly indices: Uint32Array;
  /** Subdivision stopped short at `maxTriangles`: the chord tolerance may not hold. */
  readonly truncated: boolean;
}

/** longitude, latitude (degrees), height (meters). */
type Point = readonly [number, number, number];

/** The angle (radians) between two longitude-latitude points at the center of a sphere. */
function centralAngle(
  lon0: number,
  lat0: number,
  lon1: number,
  lat1: number,
): number {
  const dLat = (lat1 - lat0) * DEG;
  const dLon = (lon1 - lon0) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat0 * DEG) * Math.cos(lat1 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The longest an edge may be (radians at the center) for the tolerance. */
export function maxEdgeAngle(tolerance: number, ellipsoid: Ellipsoid): number {
  const a = Math.max(ellipsoid.radii[0]!, ellipsoid.radii[1]!);
  const b = ellipsoid.radii[2]!;
  const radius = (a * a) / b;
  return Math.sqrt((6 * Math.max(tolerance, 1e-6)) / radius);
}

/** A ring cleaned: no closing vertex, no repeats, finite, latitude within the poles. */
function cleanRing(positions: ArrayLike<number>): Point[] {
  const out: Point[] = [];
  const n = Math.floor(positions.length / 3);
  for (let k = 0; k < n; k++) {
    const lon = positions[k * 3]!;
    const lat = positions[k * 3 + 1]!;
    const h = positions[k * 3 + 2]!;
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(h)) {
      continue;
    }
    const p: Point = [lon, Math.max(-90, Math.min(90, lat)), h];
    const last = out[out.length - 1];
    if (last && same(last, p)) {
      continue;
    }
    out.push(p);
  }
  while (out.length > 1 && same(out[0]!, out[out.length - 1]!)) {
    out.pop();
  }
  return out;
}

const same = (a: Point, b: Point): boolean =>
  Math.abs(a[1] - b[1]) < 1e-12 &&
  (Math.abs(a[0] - b[0]) < 1e-12 ||
    Math.abs(Math.abs(a[0] - b[0]) - 360) < 1e-12);

/** The shortest signed difference of two longitudes, in (-180, 180]. */
const lonDelta = (from: number, to: number): number =>
  ((((to - from + 180) % 360) + 360) % 360) - 180;

/** A ring with continuous longitudes, and how many times it winds round the Earth. */
function unwrap(ring: readonly Point[]): { ring: Point[]; turns: number } {
  const out: Point[] = [];
  let lon = ring[0]![0];
  let total = 0;
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k]!;
    if (k > 0) {
      const d = lonDelta(ring[k - 1]![0], p[0]);
      lon += d;
      total += d;
    }
    out.push([lon, p[1], p[2]]);
  }
  total += lonDelta(ring[ring.length - 1]![0], ring[0]![0]);
  return { ring: out, turns: Math.round(total / 360) };
}

/**
 * The points of the edge from `a` to `b` (both ends included), pieces no
 * longer than `step`, straight in longitude and latitude and the shortest way
 * round in longitude.
 */
function edgePoints(a: Point, b: Point, step: number): Point[] {
  const toLon = a[0] + lonDelta(a[0], b[0]);
  const pieces = Math.min(
    MAX_EDGE_PIECES,
    Math.max(1, Math.ceil(centralAngle(a[0], a[1], toLon, b[1]) / step)),
  );
  const out: Point[] = [];
  for (let j = 0; j <= pieces; j++) {
    const t = j / pieces;
    out.push([
      a[0] + (toLon - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  return out;
}

/** A closed ring's edges split into pieces no longer than `step` (each edge's last point is the next's first). */
function subdivide(ring: readonly Point[], step: number): Point[] {
  const out: Point[] = [];
  for (let k = 0; k < ring.length; k++) {
    const piece = edgePoints(ring[k]!, ring[(k + 1) % ring.length]!, step);
    out.push(...piece.slice(0, -1));
  }
  return out;
}

type Plane = "flat" | "north" | "south";

function toPlane(plane: Plane, lon: number, lat: number): [number, number] {
  if (plane === "flat") {
    return [lon, lat];
  }
  const rho = plane === "north" ? 90 - lat : lat + 90;
  return [rho * Math.cos(lon * DEG), rho * Math.sin(lon * DEG)];
}

function fromPlane(plane: Plane, x: number, y: number): [number, number] {
  if (plane === "flat") {
    return [x, y];
  }
  const rho = Math.hypot(x, y);
  const lon = Math.atan2(y, x) / DEG;
  return [lon, plane === "north" ? 90 - rho : rho - 90];
}

/** A polygon's rings, cleaned and unwrapped; undefined where it has no area to fill. */
function prepare(
  rings: ReadonlyArray<ArrayLike<number>>,
): { rings: Point[][]; plane: Plane } | undefined {
  const cleaned = rings.map(cleanRing).filter((r) => r.length >= 3);
  if (
    rings.length === 0 ||
    cleaned.length === 0 ||
    cleanRing(rings[0]!).length < 3
  ) {
    return undefined;
  }
  const outer = unwrap(cleaned[0]!);
  const mean = outer.ring.reduce((sum, p) => sum + p[0], 0) / outer.ring.length;
  const out: Point[][] = [outer.ring];
  for (const hole of cleaned.slice(1)) {
    const u = unwrap(hole).ring;
    const m = u.reduce((sum, p) => sum + p[0], 0) / u.length;
    const shift = 360 * Math.round((mean - m) / 360);
    out.push(u.map((p) => [p[0] + shift, p[1], p[2]] as Point));
  }
  let plane: Plane = "flat";
  if (outer.turns !== 0) {
    const lat =
      outer.ring.reduce((sum, p) => sum + p[1], 0) / outer.ring.length;
    plane = lat >= 0 ? "north" : "south";
  }
  return { rings: out, plane };
}

/**
 * A polygon (an outer ring, then holes; each ring's vertices as longitude and
 * latitude in degrees and height in meters, as EPSG:4979, closed or not) as
 * triangles on the ellipsoid. A degenerate polygon (no area, or fewer than
 * three distinct vertices in its outer ring) has none.
 */
export function triangulatePolygon(
  rings: ReadonlyArray<ArrayLike<number>>,
  options: FillOptions = {},
): FillMesh {
  const ellipsoid = options.ellipsoid ?? Ellipsoid.WGS84;
  const step = maxEdgeAngle(
    options.chordTolerance ?? DEFAULT_CHORD_TOLERANCE,
    ellipsoid,
  );
  const maxTriangles = options.maxTriangles ?? DEFAULT_MAX_TRIANGLES;
  const empty: FillMesh = {
    positions: new Float64Array(0),
    indices: new Uint32Array(0),
    truncated: false,
  };
  const prepared = prepare(rings);
  if (!prepared) {
    return empty;
  }
  const { plane } = prepared;
  // Edges before triangles: the rings' own vertices, subdivided.
  const split = prepared.rings.map((r) => subdivide(r, step));
  const lon: number[] = [];
  const lat: number[] = [];
  const height: number[] = [];
  const px: number[] = [];
  const py: number[] = [];
  const holes: number[] = [];
  const flat: number[] = [];
  for (const ring of split) {
    if (lon.length > 0) {
      holes.push(lon.length);
    }
    for (const p of ring) {
      const [x, y] = toPlane(plane, p[0], p[1]);
      lon.push(p[0]);
      lat.push(p[1]);
      height.push(p[2]);
      px.push(x);
      py.push(y);
      flat.push(x, y);
    }
  }
  // The outer ring's area in the plane: none, and earcut has no triangle to find.
  let area = 0;
  const outerCount = holes[0] ?? lon.length;
  for (let k = 0; k < outerCount; k++) {
    const j = (k + 1) % outerCount;
    area += px[k]! * py[j]! - px[j]! * py[k]!;
  }
  if (!(Math.abs(area) > 1e-9)) {
    return empty;
  }
  const first = earcut(flat, holes, 2);
  if (first.length === 0) {
    return empty;
  }

  // Triangles after: each split into four as often as its longest edge needs.
  const levels = new Uint8Array(first.length / 3);
  let total = 0;
  for (let t = 0; t < levels.length; t++) {
    let longest = 0;
    for (let e = 0; e < 3; e++) {
      const a = first[t * 3 + e]!;
      const b = first[t * 3 + ((e + 1) % 3)]!;
      longest = Math.max(
        longest,
        centralAngle(lon[a]!, lat[a]!, lon[b]!, lat[b]!),
      );
    }
    const k =
      longest > step
        ? Math.min(MAX_LEVELS, Math.ceil(Math.log2(longest / step)))
        : 0;
    levels[t] = k;
    total += 4 ** k;
  }
  let truncated = false;
  while (total > maxTriangles) {
    // Too many: one level fewer for every triangle that has any.
    truncated = true;
    total = 0;
    for (let t = 0; t < levels.length; t++) {
      levels[t] = Math.max(0, levels[t]! - 1);
      total += 4 ** levels[t]!;
    }
    if (levels.every((l) => l === 0)) {
      break;
    }
  }

  const mid = new Map<number, number>();
  const midpoint = (a: number, b: number): number => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = lo * 0x4000000 + hi;
    let m = mid.get(key);
    if (m === undefined) {
      m = lon.length;
      const x = (px[a]! + px[b]!) / 2;
      const y = (py[a]! + py[b]!) / 2;
      const [lo2, la2] = fromPlane(plane, x, y);
      // Longitude near the edge's own, whichever way the plane reads it.
      const near = lon[a]! + lonDelta(lon[a]!, lo2);
      lon.push(plane === "flat" ? x : near);
      lat.push(plane === "flat" ? y : la2);
      height.push((height[a]! + height[b]!) / 2);
      px.push(x);
      py.push(y);
      mid.set(key, m);
    }
    return m;
  };
  const triangles: number[] = [];
  // An explicit stack, each entry a triangle and the levels it has left.
  const stack: number[] = [];
  for (let t = 0; t < levels.length; t++) {
    stack.push(first[t * 3]!, first[t * 3 + 1]!, first[t * 3 + 2]!, levels[t]!);
    while (stack.length > 0) {
      const left = stack.pop()!;
      const c = stack.pop()!;
      const b = stack.pop()!;
      const a = stack.pop()!;
      if (left === 0) {
        triangles.push(a, b, c);
        continue;
      }
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      stack.push(a, ab, ca, left - 1);
      stack.push(ab, b, bc, left - 1);
      stack.push(ca, bc, c, left - 1);
      stack.push(ab, bc, ca, left - 1);
    }
  }

  // Earth-fixed meters, wound outward.
  const count = lon.length;
  const positions = new Float64Array(count * 3);
  const p = vec3();
  for (let v = 0; v < count; v++) {
    ellipsoid.cartographicToCartesian(
      { longitude: lon[v]! * DEG, latitude: lat[v]! * DEG, height: height[v]! },
      p,
    );
    positions[v * 3] = p[0]!;
    positions[v * 3 + 1] = p[1]!;
    positions[v * 3 + 2] = p[2]!;
  }
  const indices = new Uint32Array(triangles);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3;
    const b = indices[t + 1]! * 3;
    const c = indices[t + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const wx = positions[c]! - positions[a]!;
    const wy = positions[c + 1]! - positions[a + 1]!;
    const wz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    const out =
      nx * (positions[a]! + positions[b]! + positions[c]!) +
      ny * (positions[a + 1]! + positions[b + 1]! + positions[c + 1]!) +
      nz * (positions[a + 2]! + positions[b + 2]! + positions[c + 2]!);
    if (out < 0) {
      const swap = indices[t + 1]!;
      indices[t + 1] = indices[t + 2]!;
      indices[t + 2] = swap;
    }
  }
  return { positions, indices, truncated };
}

/** A tile's extent in degrees: the outline skips the segments that lie on its edges. */
export interface TileExtent {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

export interface OutlineOptions {
  readonly chordTolerance?: number;
  readonly ellipsoid?: Ellipsoid;
  /** The tile the rings were clipped to: its edges are not drawn. */
  readonly tile?: TileExtent;
  /** How close to an edge a vertex counts as on it, degrees (default 1e-9). */
  readonly edgeEpsilon?: number;
  /** The feature's row for every line. */
  readonly row?: number;
}

/**
 * A polygon's rings as stroke lines (vector/StrokeSet.ts): each ring's edges
 * subdivided to the chord tolerance and placed in Earth-fixed meters, as
 * open polylines. Where a ring runs along an edge of its tile (a polygon a
 * tile's extent clipped), those segments are left out and the lines on either
 * side end there, flagged as cut, so the stroke draws no cap or join at the
 * tile's edge and the neighbor tile's own stroke continues it.
 */
export function fillOutlines(
  rings: ReadonlyArray<ArrayLike<number>>,
  options: OutlineOptions = {},
): StrokeLine[] {
  const ellipsoid = options.ellipsoid ?? Ellipsoid.WGS84;
  const step = maxEdgeAngle(
    options.chordTolerance ?? DEFAULT_CHORD_TOLERANCE,
    ellipsoid,
  );
  const eps = options.edgeEpsilon ?? 1e-9;
  const tile = options.tile;
  const lines: StrokeLine[] = [];
  const p = vec3();
  const place = (q: Point): number[] => {
    ellipsoid.cartographicToCartesian(
      { longitude: q[0] * DEG, latitude: q[1] * DEG, height: q[2] },
      p,
    );
    return [p[0]!, p[1]!, p[2]!];
  };
  const onEdge = (a: Point, b: Point): boolean => {
    if (!tile) {
      return false;
    }
    const near = (x: number, edge: number) => Math.abs(x - edge) <= eps;
    return (
      (near(a[0], tile.west) && near(b[0], tile.west)) ||
      (near(a[0], tile.east) && near(b[0], tile.east)) ||
      (near(a[1], tile.south) && near(b[1], tile.south)) ||
      (near(a[1], tile.north) && near(b[1], tile.north))
    );
  };
  for (const raw of rings) {
    const cleaned = cleanRing(raw);
    if (cleaned.length < 2) {
      continue;
    }
    const ring = unwrap(cleaned).ring;
    // Segments of the closed ring, each the next vertex on from its first,
    // and whether it lies on the tile's edge (decided on the original
    // vertices, before they are subdivided: a subdivided piece of an edge
    // segment is on it too).
    const segments: Array<{ points: Point[]; skipped: boolean }> = [];
    for (let k = 0; k < ring.length; k++) {
      const next = (k + 1) % ring.length;
      segments.push({
        points: edgePoints(ring[k]!, ring[next]!, step),
        skipped: onEdge(cleaned[k]!, cleaned[next]!),
      });
    }
    // Runs of drawn segments between skipped ones, round the ring from just
    // after a skipped segment (or the start where none is).
    const firstSkipped = segments.findIndex((s) => s.skipped);
    const start = firstSkipped < 0 ? 0 : (firstSkipped + 1) % segments.length;
    let run: Point[] = [];
    let cutStart = firstSkipped >= 0;
    const flush = (cutEnd: boolean) => {
      if (run.length >= 2) {
        lines.push({
          positions: run.flatMap(place),
          ...(options.row !== undefined ? { row: options.row } : {}),
          ...(cutStart ? { cutStart: true } : {}),
          ...(cutEnd ? { cutEnd: true } : {}),
        });
      }
      run = [];
    };
    for (let i = 0; i < segments.length; i++) {
      const s = segments[(start + i) % segments.length]!;
      if (s.skipped) {
        flush(true);
        cutStart = true;
        continue;
      }
      if (run.length === 0) {
        run.push(...s.points);
      } else {
        run.push(...s.points.slice(1));
      }
    }
    flush(false);
  }
  return lines;
}

/** The content worker's job type for `triangulateFills` (io/worker.ts). */
export const FILL_TRIANGULATE_JOB = "fillTriangulate";

/** The fill job's payload: polygons flattened, so the arrays transfer. */
export interface FillJobPayload {
  /** longitude, latitude, height per vertex, every ring of every polygon. */
  readonly positions: Float64Array;
  /** Each ring's first vertex; one entry past the last ring's end. */
  readonly ringOffsets: Uint32Array;
  /** Each polygon's first ring (an index into the rings); one entry past the last. */
  readonly polygonOffsets: Uint32Array;
  readonly chordTolerance?: number;
  readonly maxTriangles?: number;
}

/** The fill job's result: every polygon's triangles, concatenated. */
export interface FillJobResult {
  /** x, y, z per vertex, Earth-fixed meters. */
  readonly positions: Float64Array;
  /** Triangle vertices, as indices into `positions`' vertices (all polygons'). */
  readonly indices: Uint32Array;
  /** Each polygon's first vertex; one entry past the last. */
  readonly vertexOffsets: Uint32Array;
  /** Each polygon's first index; one entry past the last. */
  readonly indexOffsets: Uint32Array;
  /** Polygons whose subdivision stopped short (their indices). */
  readonly truncated: Uint32Array;
}

/** `triangulatePolygon` for many polygons, as a job. */
export function triangulateFills(payload: FillJobPayload): FillJobResult {
  const polygons = payload.polygonOffsets.length - 1;
  const meshes: FillMesh[] = [];
  const truncated: number[] = [];
  for (let k = 0; k < polygons; k++) {
    const rings: Float64Array[] = [];
    for (
      let r = payload.polygonOffsets[k]!;
      r < payload.polygonOffsets[k + 1]!;
      r++
    ) {
      rings.push(
        payload.positions.subarray(
          payload.ringOffsets[r]! * 3,
          payload.ringOffsets[r + 1]! * 3,
        ),
      );
    }
    const mesh = triangulatePolygon(rings, {
      ...(payload.chordTolerance !== undefined
        ? { chordTolerance: payload.chordTolerance }
        : {}),
      ...(payload.maxTriangles !== undefined
        ? { maxTriangles: payload.maxTriangles }
        : {}),
    });
    if (mesh.truncated) {
      truncated.push(k);
    }
    meshes.push(mesh);
  }
  const vertexOffsets = new Uint32Array(polygons + 1);
  const indexOffsets = new Uint32Array(polygons + 1);
  meshes.forEach((m, k) => {
    vertexOffsets[k + 1] = vertexOffsets[k]! + m.positions.length / 3;
    indexOffsets[k + 1] = indexOffsets[k]! + m.indices.length;
  });
  const positions = new Float64Array(vertexOffsets[polygons]! * 3);
  const indices = new Uint32Array(indexOffsets[polygons]!);
  meshes.forEach((m, k) => {
    positions.set(m.positions, vertexOffsets[k]! * 3);
    const base = vertexOffsets[k]!;
    for (let i = 0; i < m.indices.length; i++) {
      indices[indexOffsets[k]! + i] = m.indices[i]! + base;
    }
  });
  return {
    positions,
    indices,
    vertexOffsets,
    indexOffsets,
    truncated: new Uint32Array(truncated),
  };
}

/** What the fill job hands back, to transfer. */
export function fillJobTransfer(result: FillJobResult): ArrayBuffer[] {
  return [
    result.positions.buffer,
    result.indices.buffer,
    result.vertexOffsets.buffer,
    result.indexOffsets.buffer,
    result.truncated.buffer,
  ] as ArrayBuffer[];
}
