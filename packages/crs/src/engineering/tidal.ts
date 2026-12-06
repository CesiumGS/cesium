// Tidal datums from NOAA's VDatum surfaces (CS-1745; CS-255's answer: setup
// fetches them from NOAA, and nothing is re-hosted).
//
// PROJ-data has no grid for MLLW, MLW, MHW or MHHW (EPSG:5866 to 5869), so
// an engineering frame on one of them is unavailable until a person runs
// `npm run setup -- --tidal` and hands the frame the surfaces it stored
// (`EngineeringFrameDefinition.tidalSurfaces`). The frame then reads the
// datum in two steps: PROJ relates the CRS with NAVD88 height in place of
// the tidal datum (GEOID18 and the rest of PROJ-data), and the surfaces
// here relate NAVD88 to the tidal datum:
//
//   height above the datum = NAVD88 height + tss - datum
//
// where `tss` is NOAA's topography of the sea surface (the location of NAVD88
// relative to local mean sea level) and `datum` the tidal datum's location
// relative to local mean sea level (negative for MLLW and MLW, positive for
// MHW and MHHW), both in meters. NOAA's own words:
// https://vdatum.noaa.gov/docs/gtx_info.html.
//
// This module is plain and browser-safe: bytes in, numbers out. Reading
// NOAA's zips from the setup store is `scripts/tidalStore.mjs`'s. Its
// TypeScript stays erasable (no enums or parameter properties), so Node can
// load it as it is.
import type { RecordedOperation } from "./crs.ts";

/** The tidal datums NOAA's VDatum surfaces give, as EPSG names their vertical CRSs. */
export type TidalDatum = "MLLW" | "MLW" | "MHW" | "MHHW";

/**
 * The EPSG vertical CRS of each tidal datum: 5866 MLLW depth, 5867 MLW
 * depth, 5868 MHW height and 5869 MHHW height. VDatum also has MTL, DTL and
 * local mean sea level; EPSG has no vertical CRS for those, so no frame
 * names them.
 */
export const TIDAL_VERTICAL_CRS: Readonly<Record<number, TidalDatum>> = {
  5866: "MLLW",
  5867: "MLW",
  5868: "MHW",
  5869: "MHHW",
};

/** EPSG:5703, NAVD88 height (meters, up): the datum PROJ relates the CRS with instead. */
export const NAVD88_HEIGHT_WKID = 5703;

/** The tidal datum a vertical CRS code names, if it names one. */
export function tidalDatumOf(
  vcsWkid: number | undefined,
): TidalDatum | undefined {
  return vcsWkid === undefined ? undefined : TIDAL_VERTICAL_CRS[vcsWkid];
}

/**
 * A VDatum grid (`.gtx`, binary): heights in meters on a regular geographic
 * grid on NAD83(2011), rows from the south and columns from the west, the
 * first value at the lower left. `west` is east longitude in degrees from 0
 * to 360, as the file has it. Null values (NOAA writes -88.8888) are NaN
 * here.
 */
export interface GtxGrid {
  readonly south: number;
  readonly west: number;
  /** Degrees between rows. */
  readonly dLat: number;
  /** Degrees between columns. */
  readonly dLon: number;
  readonly rows: number;
  readonly cols: number;
  /** `rows * cols` heights, row by row from the south. */
  readonly values: Float32Array;
}

/** NOAA's null: any value this close to -88.8888 is no data. */
const NULL_VALUE = -88.8888;
const HEADER_BYTES = 40;
/** A grid larger than this many values is refused (the largest in NOAA's regions has about 12 million). */
const MAX_VALUES = 100_000_000;

/**
 * Reads a binary GTX file: a 40-byte big-endian header (the lower-left
 * latitude and longitude, the latitude and longitude spacing, all float64,
 * then the row and column counts, int32) and `rows * cols` float32 heights.
 * Throws, naming what is wrong, for anything else (an ASCII grid included).
 * Bytes past the heights are ignored.
 */
export function parseGtx(bytes: Uint8Array): GtxGrid {
  if (bytes.byteLength < HEADER_BYTES) {
    throw new RangeError(
      `GTX grid: ${bytes.byteLength} bytes, fewer than its ${HEADER_BYTES}-byte header`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const south = view.getFloat64(0);
  const west = view.getFloat64(8);
  const dLat = view.getFloat64(16);
  const dLon = view.getFloat64(24);
  const rows = view.getInt32(32);
  const cols = view.getInt32(36);
  const finite = [south, west, dLat, dLon].every(Number.isFinite);
  if (
    !finite ||
    !(dLat > 0) ||
    !(dLon > 0) ||
    !(rows >= 2) ||
    !(cols >= 2) ||
    rows * cols > MAX_VALUES ||
    Math.abs(south) > 90 ||
    west < -360 ||
    west > 360
  ) {
    throw new RangeError(
      "GTX grid: the header isn't a binary VDatum grid's (it may be an ASCII grid, which isn't read)",
    );
  }
  const count = rows * cols;
  if (bytes.byteLength < HEADER_BYTES + count * 4) {
    throw new RangeError(
      `GTX grid: ${bytes.byteLength} bytes, fewer than ${HEADER_BYTES + count * 4} for ${rows} rows by ${cols} columns`,
    );
  }
  const values = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = view.getFloat32(HEADER_BYTES + i * 4);
    values[i] = Number.isFinite(v) && Math.abs(v - NULL_VALUE) > 1e-3 ? v : NaN;
  }
  return { south, west, dLat, dLon, rows, cols, values };
}

/** Whether a position is inside the grid's extent, ignoring nulls. */
function inExtent(grid: GtxGrid, lon: number, lat: number): boolean {
  const east = grid.west + (grid.cols - 1) * grid.dLon;
  const north = grid.south + (grid.rows - 1) * grid.dLat;
  return (
    lat >= grid.south &&
    lat <= north &&
    eastLongitudeIn(lon, grid.west, east) !== undefined
  );
}

/** `lon` (degrees, any turn) as the east longitude within [west, east], if it is in. */
function eastLongitudeIn(
  lon: number,
  west: number,
  east: number,
): number | undefined {
  let l = lon - 360 * Math.floor((lon - west) / 360);
  if (l < west) {
    l += 360;
  }
  return l <= east ? l : undefined;
}

/**
 * The grid's height at a position, in meters, or undefined where the grid
 * has none. All four surrounding values present: bilinear, as NOAA's tidal
 * transformation uses. Some null: the inverse-distance-weighted mean of the
 * ones present (NOAA's rule where more than one is null; a single null is
 * handled the same here). All null, or outside the grid: undefined.
 */
export function sampleGtx(
  grid: GtxGrid,
  lonDegrees: number,
  latDegrees: number,
): number | undefined {
  if (!Number.isFinite(lonDegrees) || !Number.isFinite(latDegrees)) {
    return undefined;
  }
  const east = grid.west + (grid.cols - 1) * grid.dLon;
  const lon = eastLongitudeIn(lonDegrees, grid.west, east);
  const north = grid.south + (grid.rows - 1) * grid.dLat;
  if (lon === undefined || latDegrees < grid.south || latDegrees > north) {
    return undefined;
  }
  const x = (lon - grid.west) / grid.dLon;
  const y = (latDegrees - grid.south) / grid.dLat;
  const i = Math.min(Math.floor(x), grid.cols - 2);
  const j = Math.min(Math.floor(y), grid.rows - 2);
  const fx = x - i;
  const fy = y - j;
  const at = (dj: number, di: number) =>
    grid.values[(j + dj) * grid.cols + (i + di)]!;
  const v00 = at(0, 0);
  const v01 = at(0, 1);
  const v10 = at(1, 0);
  const v11 = at(1, 1);
  if (
    !Number.isNaN(v00) &&
    !Number.isNaN(v01) &&
    !Number.isNaN(v10) &&
    !Number.isNaN(v11)
  ) {
    return (
      v00 * (1 - fx) * (1 - fy) +
      v01 * fx * (1 - fy) +
      v10 * (1 - fx) * fy +
      v11 * fx * fy
    );
  }
  let weights = 0;
  let sum = 0;
  for (const [v, cx, cy] of [
    [v00, 0, 0],
    [v01, 1, 0],
    [v10, 0, 1],
    [v11, 1, 1],
  ] as const) {
    if (Number.isNaN(v)) {
      continue;
    }
    const d2 = (fx - cx) ** 2 + (fy - cy) ** 2;
    if (d2 === 0) {
      return v;
    }
    weights += 1 / d2;
    sum += v / d2;
  }
  return weights === 0 ? undefined : sum / weights;
}

/** One VDatum region's surfaces: the sea-surface topography and the tidal datums it has. */
export interface TidalRegionSurfaces {
  /** NOAA's region code, `NYgr8bay34_8301`. */
  readonly name: string;
  /**
   * NOAA's maximum cumulative uncertainty for the region, in meters, one
   * standard deviation: the random error of the whole chain from the
   * ellipsoid to a tidal datum, source data included, without systematic
   * errors such as subsidence (NOAA's "Estimation of Vertical Uncertainties
   * in VDatum", Table 1).
   */
  readonly sigma: number;
  /** A caveat NOAA states for the region, when it states one. */
  readonly note?: string;
  /** NAVD88 relative to local mean sea level. */
  readonly tss: GtxGrid;
  /** Each datum's location relative to local mean sea level. */
  readonly datums: Readonly<Partial<Record<TidalDatum, GtxGrid>>>;
}

/** What the surfaces say at a position for one datum. */
export interface TidalOffset {
  /**
   * Meters to add to a NAVD88 height to get the height above the datum:
   * `tss - datum`.
   */
  readonly offset: number;
  /** The standard uncertainty in meters (the region's). */
  readonly sigma: number;
  /** The region the value came from. */
  readonly region: string;
  readonly note?: string;
}

/** A set of regions' tidal surfaces, as `tidalSurfaces` builds it. */
export interface TidalSurfaces {
  readonly regions: readonly TidalRegionSurfaces[];
  /** The credit a frame lists: NOAA/NOS's VDatum, as its terms ask. */
  readonly credit: string;
  /**
   * The offset at a position (degrees) for `datum`: from the finest
   * region whose tidal-datum grid and sea-surface grid both have a value
   * there (the smaller cell, then the lower uncertainty, then the name);
   * undefined where none does. NOAA's own software picks a region by its
   * own priority list, which isn't read here, so where two regions overlap
   * the two can differ.
   */
  at(lon: number, lat: number, datum: TidalDatum): TidalOffset | undefined;
  /**
   * The largest `sigma` among the regions that have `datum` and whose grid
   * extent meets `area` (degrees), or among all that have it with no area;
   * undefined when none does.
   */
  sigmaWithin(
    datum: TidalDatum,
    area?: {
      readonly west: number;
      readonly south: number;
      readonly east: number;
      readonly north: number;
    },
  ): number | undefined;
}

/** The credit NOAA's terms ask for: where the data came from, and what was done to it. */
export const TIDAL_CREDIT =
  "Tidal datum surfaces: NOAA/NOS VDatum (NGS, Office of Coast Survey, CO-OPS), https://vdatum.noaa.gov. The grids are read by this engine, not by NOAA's VDatum software.";

/** The regions' extents meet a box (degrees; the box's west to east may cross 180). */
function meets(
  grid: GtxGrid,
  area: {
    readonly west: number;
    readonly south: number;
    readonly east: number;
    readonly north: number;
  },
): boolean {
  const north = grid.south + (grid.rows - 1) * grid.dLat;
  if (area.north < grid.south || area.south > north) {
    return false;
  }
  const gridEast = grid.west + (grid.cols - 1) * grid.dLon;
  const width =
    area.east >= area.west
      ? area.east - area.west
      : area.east + 360 - area.west;
  // The box's west edge in the grid's 0 to 360 east longitude, a turn either way.
  return [-360, 0, 360].some((turn) => {
    const west = area.west + turn;
    return west + width >= grid.west && west <= gridEast;
  });
}

/**
 * The caveats NOAA states (`TidalRegionSurfaces.note`) for the regions that
 * have `datum` and whose grid extent meets `area` (degrees), or for all that
 * have it with no area, each with its region's name, in the regions' order.
 * The same regions as `sigmaWithin`'s.
 */
export function notesWithin(
  surfaces: TidalSurfaces,
  datum: TidalDatum,
  area?: {
    readonly west: number;
    readonly south: number;
    readonly east: number;
    readonly north: number;
  },
): readonly string[] {
  const notes: string[] = [];
  for (const region of surfaces.regions) {
    const grid = region.datums[datum];
    if (
      region.note === undefined ||
      grid === undefined ||
      (area !== undefined && !meets(grid, area))
    ) {
      continue;
    }
    notes.push(`${region.name}: ${region.note}`);
  }
  return notes;
}

/**
 * `regions` as one set of surfaces. Throws for none, a duplicate name, or a
 * non-positive `sigma`.
 */
export function tidalSurfaces(
  regions: readonly TidalRegionSurfaces[],
  credit: string = TIDAL_CREDIT,
): TidalSurfaces {
  if (regions.length === 0) {
    throw new RangeError("tidalSurfaces: no regions given");
  }
  const names = new Set<string>();
  for (const region of regions) {
    if (names.has(region.name)) {
      throw new RangeError(
        `tidalSurfaces: region ${region.name} is given twice`,
      );
    }
    names.add(region.name);
    if (!(region.sigma > 0 && Number.isFinite(region.sigma))) {
      throw new RangeError(
        `tidalSurfaces: region ${region.name}'s sigma must be a positive number of meters, got ${region.sigma}`,
      );
    }
  }
  const held = [...regions];
  const cell = (r: TidalRegionSurfaces, datum: TidalDatum) => {
    const grid = r.datums[datum];
    return grid === undefined ? Infinity : grid.dLat * grid.dLon;
  };
  return {
    regions: held,
    credit,
    at(lon, lat, datum) {
      let best: TidalRegionSurfaces | undefined;
      let bestOffset = NaN;
      for (const region of held) {
        const grid = region.datums[datum];
        if (grid === undefined || !inExtent(grid, lon, lat)) {
          continue;
        }
        const level = sampleGtx(grid, lon, lat);
        const tss =
          level === undefined ? undefined : sampleGtx(region.tss, lon, lat);
        if (level === undefined || tss === undefined) {
          continue;
        }
        const better =
          best === undefined ||
          cell(region, datum) < cell(best, datum) ||
          (cell(region, datum) === cell(best, datum) &&
            (region.sigma < best.sigma ||
              (region.sigma === best.sigma && region.name < best.name)));
        if (better) {
          best = region;
          bestOffset = tss - level;
        }
      }
      return best === undefined
        ? undefined
        : {
            offset: bestOffset,
            sigma: best.sigma,
            region: best.name,
            ...(best.note !== undefined && { note: best.note }),
          };
    },
    sigmaWithin(datum, area) {
      let sigma: number | undefined;
      for (const region of held) {
        const grid = region.datums[datum];
        if (grid === undefined || (area !== undefined && !meets(grid, area))) {
          continue;
        }
        sigma = Math.max(sigma ?? 0, region.sigma);
      }
      return sigma;
    },
  };
}

/** The message for a position no region's surfaces cover. */
function uncovered(datum: TidalDatum, lon: number, lat: number): RangeError {
  return new RangeError(
    `${datum} is unavailable at ${lon}°, ${lat}°: none of the loaded VDatum regions has a ${datum} surface and a sea-surface topography there`,
  );
}

/**
 * `base` (PROJ's operation for the CRS with NAVD88 height in place of the
 * tidal datum, heights in meters up) as an operation on heights above
 * `datum`, in meters up. A position no region covers throws a `RangeError`
 * naming it.
 *
 * Its accuracy is `base`'s and `sigma` (NOAA's published uncertainty, 1σ)
 * together, as the root of the sum of squares: NOAA's figure is for the
 * chain from NAD83, and PROJ's states what the design CRS adds to reach the
 * body's ellipsoid (for NAD83(2011) to WGS 84, about 2 m), so neither alone
 * is the frame's. NOAA's figure holds a geoid term of its own (5 cm), so the
 * geoid is counted twice, which can only overstate. When PROJ states none,
 * the accuracy is undefined, with a note that keeps `base`'s own (and says
 * when `base` is a ballpark): NOAA's figure alone would claim more than the
 * chain supports.
 *
 * `notes` are NOAA's caveats for the regions in the area (`notesWithin`):
 * the description lists them, and so does the accuracy note when there is
 * one.
 */
export function tidalOperation(
  base: RecordedOperation,
  surfaces: TidalSurfaces,
  datum: TidalDatum,
  sigma: number,
  notes: readonly string[] = [],
): RecordedOperation {
  const accuracy =
    base.accuracy === undefined ? undefined : Math.hypot(base.accuracy, sigma);
  const caveats =
    notes.length === 0 ? "" : ` NOAA's caveats: ${notes.join(" ")}`;
  const why = base.ballpark
    ? "PROJ states no accuracy for the NAVD88 height's operation, a ballpark that ignores the geoid"
    : "PROJ states no accuracy for the NAVD88 height's operation";
  return {
    ...base,
    accuracy,
    ...(accuracy === undefined && {
      accuracyNote: `${why}${base.accuracyNote === undefined ? "" : ` (${base.accuracyNote})`}, so NOAA's ${sigma} m alone isn't taken for the frame's.${caveats}`,
    }),
    description: `${base.description}, then ${datum} from NOAA's VDatum surfaces (NAVD88 height + tss - ${datum}; NOAA's maximum cumulative uncertainty, ${sigma} m, 1σ).${caveats}`,
    forward(xyz, out = new Float64Array(3)) {
      // Read the height first: `out` may be `xyz`.
      const height = xyz[2] ?? 0;
      // The horizontal part and the geoid at NAVD88 height 0.
      base.forward([xyz[0]!, xyz[1]!, 0], out);
      const lon = out[0]!;
      const lat = out[1]!;
      const there = surfaces.at(lon, lat, datum);
      if (there === undefined) {
        throw uncovered(datum, lon, lat);
      }
      out[2] = out[2]! + height - there.offset;
      return out;
    },
    inverse(xyz, out = new Float64Array(3)) {
      const there = surfaces.at(xyz[0]!, xyz[1]!, datum);
      if (there === undefined) {
        throw uncovered(datum, xyz[0]!, xyz[1]!);
      }
      base.inverse(xyz, out);
      out[2] = out[2]! + there.offset;
      return out;
    },
  };
}
