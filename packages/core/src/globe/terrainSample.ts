// Terrain heights and gradients at many points, as jobs (CS-1206): the
// styling runtime's `terrain.height` and `terrain.gradient` inputs on the CPU
// (styling/viewerInputs.ts). Every per-point step runs on a worker, in two
// jobs (`TerrainSource.sampleJob`):
//
// 1. `terrainLocate`: from a compact index of the loaded tiles (addresses,
//    no surfaces), each point's finest tile with heights, found by address
//    level by level, and the distinct tiles the points use.
// 2. `terrainSample`: from those tiles' surfaces only, each sent once, each
//    point's triangle, height and slope, and whether a clip region holds it.
//
// The page walks the tile tree once per job to build the index and copies
// the used surfaces once each; it does nothing per point.
import {
  clipPlane,
  inBounds,
  insideClipShape,
  type ClipShape,
} from "./terrainClip.ts";
import type { Rectangle, TerrainHeights } from "./quantizedMesh.ts";

/** The content worker's job types (`io/worker.ts`). */
export const TERRAIN_LOCATE_JOB = "terrainLocate";
export const TERRAIN_SAMPLE_JOB = "terrainSample";

/**
 * The loaded tile tree as the locate job reads it: four numbers a tile,
 * `level, x, y, hasHeights` (1 or 0), for every tile on a path from the
 * roots that skips tiles filled from their parent, as
 * `TerrainSource.sampleHeight` walks it. Addresses are the source's
 * geographic tiling: two tiles at level 0, rows from the south.
 */
export type TerrainTileIndex = Int32Array;

/** The locate job's payload. */
export interface TerrainLocatePayload {
  /** Longitude and latitude pairs, radians: transferred, and sent back. */
  readonly positions: Float64Array;
  readonly index: TerrainTileIndex;
}

/** Where each point's finest tile is. */
export interface TerrainLocation {
  readonly positions: Float64Array;
  /** Per point, its tile's place in `used`, or -1 where none has heights. */
  readonly slot: Int32Array;
  /** The index entries (tile numbers) the points use, each once. */
  readonly used: Int32Array;
}

/** A tile's surface as the sample job reads it: no normals. */
export interface SampleTile {
  readonly rectangle: Rectangle;
  readonly heights: Pick<
    TerrainHeights,
    "u" | "v" | "h" | "triangles" | "minimumHeight" | "maximumHeight"
  >;
}

/**
 * A clip region that isn't ground, as the sample job tests it: the fields
 * of the engine's `ClipShape` the CPU test reads (`TerrainClips.clippedAt`).
 * They are listed here, not picked from `ClipShape`: that type is internal
 * to the engine, so the published declarations of this file can't name it.
 */
export type SampleClip =
  | { readonly everywhere: true }
  | {
      /** Earth-fixed anchor on the ellipsoid, m. */
      readonly anchor: Float64Array;
      /** The anchor's east, north and up axes. */
      readonly east: Float64Array;
      readonly north: Float64Array;
      readonly up: Float64Array;
      /** From the anchor down its normal to the polar axis, m. */
      readonly radius: number;
      /** Vertices in the plane, x and y interleaved, m. */
      readonly xy: Float64Array;
      /** The vertices' box in the plane: min x, min y, max x, max y. */
      readonly box: readonly [number, number, number, number];
      /** Longitude and latitude bounds, radians; west > east across 180°. */
      readonly bounds: Rectangle;
    };

/** The sample job's payload. */
export interface TerrainSamplePayload {
  /** Longitude and latitude pairs, radians: transferred, and sent back. */
  readonly positions: Float64Array;
  /** Per point, its tile in `tiles`, or -1 (`TerrainLocation.slot`). */
  readonly slot: Int32Array;
  /** The used tiles' surfaces; null where a tile unloaded meanwhile. */
  readonly tiles: readonly (SampleTile | null)[];
  /** The ellipsoid without terrain data: height 0 and slope 0 everywhere. */
  readonly flat: boolean;
  /**
   * The body's ellipsoid, an ellipsoid of revolution: equatorial and polar
   * radii, meters (WGS84's for the Earth).
   */
  readonly ellipsoid: readonly [number, number];
  /** Regions where the terrain isn't ground (`TerrainClips`). */
  readonly clips: readonly SampleClip[];
}

/**
 * Terrain under each point. Where no loaded tile's triangle holds a point,
 * inside a clip region, or within about 6 micrometers of a pole (where east
 * has no direction), `found` is 0 and its height and gradient are NaN: a
 * missing value, not a number (CS-1142).
 */
export interface TerrainSamples {
  /** The points asked about, longitude and latitude pairs in radians. */
  readonly positions: Float64Array;
  /** Height above the body's ellipsoid, meters, per point. */
  readonly heights: Float64Array;
  /**
   * The rise per meter east and per meter north (meters per meter) per
   * point, in pairs: the slope of the tile's triangle there, which is
   * constant over the triangle.
   */
  readonly gradients: Float64Array;
  /** 1 where a tile answered, else 0. */
  readonly found: Uint8Array;
}

/** The tile at `level` holding a point, in the source's geographic tiling. */
export function tileAddress(
  level: number,
  longitude: number,
  latitude: number,
): { x: number; y: number } {
  const size = Math.PI / 2 ** level;
  const columns = 2 ** (level + 1);
  const rows = 2 ** level;
  const x = Math.floor((longitude + Math.PI) / size);
  const y = Math.floor((latitude + Math.PI / 2) / size);
  return {
    x: Math.min(Math.max(x, 0), columns - 1),
    y: Math.min(Math.max(y, 0), rows - 1),
  };
}

/** The deepest level any tree reaches: far below any terrain's last. */
const MAX_LEVEL = 30;

/**
 * Each point's finest tile with heights: the locate job's body, a pure
 * function of its payload. A point walks down its path level by level, by
 * address, and stops where the path leaves the index, so it costs the
 * path's depth, not the number of tiles. On an edge between two tiles of
 * one level the tile east or north of it answers.
 */
export function locateTiles(payload: TerrainLocatePayload): TerrainLocation {
  const { positions, index } = payload;
  // Per level, the index entry of each tile by y·columns + x.
  const levels: Map<number, number>[] = [];
  for (let e = 0; e + 3 < index.length; e += 4) {
    const level = index[e]!;
    if (level < 0 || level > MAX_LEVEL) {
      continue;
    }
    (levels[level] ??= new Map()).set(
      index[e + 2]! * 2 ** (level + 1) + index[e + 1]!,
      e / 4,
    );
  }
  const count = Math.floor(positions.length / 2);
  const slot = new Int32Array(count).fill(-1);
  const usedSlot = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const longitude = positions[2 * i]!;
    const latitude = positions[2 * i + 1]!;
    let finest = -1;
    // Outside the tiling (or NaN) no tile holds it, as `sampleHeight`'s
    // rectangle test finds none.
    const inside =
      longitude >= -Math.PI &&
      longitude <= Math.PI &&
      latitude >= -Math.PI / 2 &&
      latitude <= Math.PI / 2;
    for (let level = 0; inside && level < levels.length; level++) {
      const { x, y } = tileAddress(level, longitude, latitude);
      const entry = levels[level]?.get(y * 2 ** (level + 1) + x);
      if (entry === undefined) {
        break;
      }
      if (index[4 * entry + 3]) {
        finest = entry;
      }
    }
    if (finest >= 0) {
      let s = usedSlot.get(finest);
      if (s === undefined) {
        s = usedSlot.size;
        usedSlot.set(finest, s);
      }
      slot[i] = s;
    }
  }
  return { positions, slot, used: Int32Array.from(usedSlot.keys()) };
}

/**
 * The plane of the triangle holding (u, v) in a tile's quantized grid
 * (0..32767): its height there in meters and the height's rate per
 * quantized unit along u and v. Undefined where no triangle holds it. The
 * search and the barycentric test are `interpolateHeight`'s, so the height
 * is the same, and a degenerate triangle (NaN weights) is skipped as there.
 */
function trianglePlane(
  t: SampleTile["heights"],
  u: number,
  v: number,
): { height: number; du: number; dv: number } | undefined {
  const { u: us, v: vs, h: hs, triangles } = t;
  const scale = (t.maximumHeight - t.minimumHeight) / 32767;
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const i0 = triangles[i]!;
    const i1 = triangles[i + 1]!;
    const i2 = triangles[i + 2]!;
    const u0 = us[i0]!,
      u1 = us[i1]!,
      u2 = us[i2]!;
    const v0 = vs[i0]!,
      v1 = vs[i1]!,
      v2 = vs[i2]!;
    if (
      u < Math.min(u0, u1, u2) ||
      u > Math.max(u0, u1, u2) ||
      v < Math.min(v0, v1, v2) ||
      v > Math.max(v0, v1, v2)
    ) {
      continue;
    }
    const x1mx3 = u0 - u2;
    const x3mx2 = u2 - u1;
    const y2my3 = v1 - v2;
    const y1my3 = v0 - v2;
    const inverse = 1 / (y2my3 * x1mx3 + x3mx2 * y1my3);
    const l1 = (y2my3 * (u - u2) + x3mx2 * (v - v2)) * inverse;
    const l2 = (-y1my3 * (u - u2) + x1mx3 * (v - v2)) * inverse;
    const l3 = 1 - l1 - l2;
    if (!(l1 >= -1e-15 && l2 >= -1e-15 && l3 >= -1e-15)) {
      continue;
    }
    const h0 = hs[i0]!,
      h1 = hs[i1]!,
      h2 = hs[i2]!;
    // The plane's slopes from two edges (Cramer's rule).
    const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    const du = ((h1 - h0) * (v2 - v0) - (h2 - h0) * (v1 - v0)) / det;
    const dv = ((h2 - h0) * (u1 - u0) - (h1 - h0) * (u2 - u0)) / det;
    return {
      height: t.minimumHeight + (l1 * h0 + l2 * h1 + l3 * h2) * scale,
      du: du * scale,
      dv: dv * scale,
    };
  }
  return undefined;
}

/**
 * Whether a clip region holds a point at a longitude, latitude and height
 * (`TerrainClips.clippedAt`'s test), the point on an ellipsoid of
 * revolution with equatorial radius `a` and squared eccentricity `e2`.
 */
function clipped(
  clips: readonly SampleClip[],
  longitude: number,
  latitude: number,
  height: number,
  a: number,
  e2: number,
  point: Float64Array,
  plane: Float64Array,
): boolean {
  let placed = false;
  for (const clip of clips) {
    if ("everywhere" in clip) {
      return true;
    }
    if (!inBounds(clip.bounds, longitude, latitude)) {
      continue;
    }
    if (!placed) {
      const sin = Math.sin(latitude);
      const cos = Math.cos(latitude);
      const n = a / Math.sqrt(1 - e2 * sin * sin);
      point[0] = (n + height) * cos * Math.cos(longitude);
      point[1] = (n + height) * cos * Math.sin(longitude);
      point[2] = (n * (1 - e2) + height) * sin;
      placed = true;
    }
    if (
      clipPlane(clip, point, plane) &&
      insideClipShape(clip as ClipShape, plane[0]!, plane[1]!)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Samples the terrain at each point: the sample job's body, a pure
 * function of its payload. Each point reads the tile the locate job found
 * for it, in constant time.
 */
export function sampleTerrain(payload: TerrainSamplePayload): TerrainSamples {
  const { positions, slot, tiles, flat, clips } = payload;
  const [a, b] = payload.ellipsoid;
  const e2 = 1 - (b * b) / (a * a);
  const count = Math.floor(positions.length / 2);
  const heights = new Float64Array(count).fill(NaN);
  const gradients = new Float64Array(count * 2).fill(NaN);
  const found = new Uint8Array(count);
  const point = new Float64Array(3);
  const plane = new Float64Array(2);
  for (let i = 0; i < count; i++) {
    const longitude = positions[2 * i]!;
    const latitude = positions[2 * i + 1]!;
    const cos = Math.cos(latitude);
    // At a pole east has no direction: the slope, so the sample, is missing.
    if (Math.abs(cos) < 1e-12) {
      continue;
    }
    let height = 0;
    let east = 0;
    let north = 0;
    if (!flat) {
      const tile = tiles[slot[i]!];
      if (!tile) {
        continue;
      }
      const r = tile.rectangle;
      const width = r.east - r.west;
      const tall = r.north - r.south;
      const u = Math.min(Math.max((longitude - r.west) / width, 0), 1) * 32767;
      const v = Math.min(Math.max((latitude - r.south) / tall, 0), 1) * 32767;
      const p = trianglePlane(tile.heights, u, v);
      if (!p) {
        continue;
      }
      // Meters along the ellipsoid per radian, at the point's height: east
      // along the parallel ((N + h) cos φ) and north along the meridian
      // (M + h).
      const sin = Math.sin(latitude);
      const w2 = 1 - e2 * sin * sin;
      const n = a / Math.sqrt(w2);
      const m = (a * (1 - e2)) / (w2 * Math.sqrt(w2));
      height = p.height;
      east = (p.du * 32767) / width / ((n + height) * cos);
      north = (p.dv * 32767) / tall / (m + height);
    }
    if (
      clips.length > 0 &&
      clipped(clips, longitude, latitude, height, a, e2, point, plane)
    ) {
      continue;
    }
    heights[i] = height;
    gradients[2 * i] = east;
    gradients[2 * i + 1] = north;
    found[i] = 1;
  }
  return { positions, heights, gradients, found };
}

/** What a locate reply hands over rather than copies. */
export function terrainLocateTransfer(
  location: TerrainLocation,
): ArrayBuffer[] {
  return [
    location.positions.buffer as ArrayBuffer,
    location.slot.buffer as ArrayBuffer,
    location.used.buffer as ArrayBuffer,
  ];
}

/** What a sample reply hands over rather than copies. */
export function terrainSampleTransfer(samples: TerrainSamples): ArrayBuffer[] {
  return [
    samples.positions.buffer as ArrayBuffer,
    samples.heights.buffer as ArrayBuffer,
    samples.gradients.buffer as ArrayBuffer,
    samples.found.buffer as ArrayBuffer,
  ];
}
