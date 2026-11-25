/**
 * How a source's tiles divide the globe (CS-810): a list of tile matrices,
 * one per level, each a grid of equal tiles in one projection, addressed
 * (x, y, level) with x counted from the west and y from the north.
 *
 * - The two built-in quadtrees: `TilingScheme.webMercator` (one tile at
 *   level 0: XYZ, Bing quadkeys, OGC's `WebMercatorQuad`) and
 *   `TilingScheme.geographic` (two tiles at level 0: TMS terrain, OGC's
 *   `WorldCRS84Quad`). Each level halves the tiles of the one above.
 * - Any other set of matrices in those two projections, from an OGC tile
 *   matrix set (`TilingScheme.fromTileMatrixSet`): what a WMTS service or
 *   OGC API Tiles serves. Its levels need not halve, its tiles may hang
 *   past the world's edge, and its first level may have any number of
 *   tiles.
 *
 * A matrix set in another projection (a national grid, a polar
 * stereographic set) needs reprojection on the way into the globe's
 * geographic tiles, which the compositor doesn't do: `fromTileMatrixSet`
 * refuses it, naming the reference system.
 *
 * Positions on the globe are longitude and latitude in radians. A tile's
 * "northing" is its projection's vertical coordinate over the WGS84
 * equatorial radius (Web Mercator) or the latitude itself (geographic), in
 * radians either way, so both projections share one set of formulas.
 */
import type { Rectangle } from "./quantizedMesh.ts";

/** The projections the globe's imagery compositor maps from. */
export type TileProjection = "webMercator" | "geographic";

/** One level of a tiling scheme: a grid of equal tiles. */
export interface TileMatrix {
  /**
   * The level's name in requests: WMTS's `TileMatrix`, OGC API Tiles'
   * `{tileMatrix}`. The built-in quadtrees name each by its number.
   */
  readonly id: string;
  /** Longitude of column 0's west edge, radians. */
  readonly west: number;
  /** Northing (see the module's header) of row 0's north edge, radians. */
  readonly north: number;
  /** One tile's width in longitude, radians. */
  readonly tileWidth: number;
  /** One tile's height in northing, radians. */
  readonly tileHeight: number;
  /** Tiles across. */
  readonly columns: number;
  /** Tiles down. */
  readonly rows: number;
  /**
   * A tile's width in pixels, when the scheme says (a tile matrix set
   * does); else the source's `tileSize` is used.
   */
  readonly pixelWidth?: number;
}

/** A tile's extent in its reference system's units, for bounding-box requests. */
export interface TileBounds {
  /** West, south, east and north, in `TilingScheme.crs`'s units: meters (EPSG:3857) or degrees (CRS84, longitude first). */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** WGS84's equatorial radius, meters: Web Mercator's sphere. */
const RADIUS = 6378137;
const DEG = Math.PI / 180;
/** Web Mercator's latitude limit, radians (85.05112878°). */
const MAX_LATITUDE = 1.4844222297453324;
/**
 * Levels the built-in quadtrees list: at level 30 a Web Mercator tile is
 * about 3.7 cm across at the equator (40,075 km over 2³⁰), its texels well
 * under a millimeter.
 */
const QUAD_LEVELS = 31;
/** OGC's standardized rendering pixel, meters (WMTS 1.0, 6.1). */
const STANDARD_PIXEL = 0.00028;

/** Web Mercator y in [0, 1], 0 at the north limit. */
function mercatorY(latitude: number): number {
  const lat = Math.min(Math.max(latitude, -MAX_LATITUDE), MAX_LATITUDE);
  const s = Math.sin(lat);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

export class TilingScheme {
  /**
   * Web Mercator's quadtree: one tile at level 0, rows from the north
   * (XYZ, Bing quadkeys; OGC's `WebMercatorQuad`, EPSG:3857).
   */
  static readonly webMercator = new TilingScheme(
    "webMercator",
    "WebMercatorQuad",
    "EPSG:3857",
    [],
    "webMercator",
  );

  /**
   * The geographic quadtree: two tiles at level 0, rows from the north
   * (OGC's `WorldCRS84Quad`; TMS terrain counts the same rows from the
   * south).
   */
  static readonly geographic = new TilingScheme(
    "geographic",
    "WorldCRS84Quad",
    "OGC:CRS84",
    [],
    "geographic",
  );

  private constructor(
    readonly projection: TileProjection,
    /** The scheme's name (a tile matrix set's `id`). */
    readonly id: string,
    /**
     * Its reference system, for requests that name one: `"EPSG:3857"` or
     * `"OGC:CRS84"` for the built-ins, else as the matrix set gave it.
     */
    readonly crs: string,
    private readonly matrices: readonly TileMatrix[],
    /** Set for the two built-in quadtrees. */
    private readonly quad?: TileProjection,
  ) {}

  /**
   * A scheme from an OGC tile matrix set as JSON: the Two Dimensional Tile
   * Matrix Set standard's encoding (OGC 17-083r4, as OGC API Tiles serves
   * it), or its 1.0 encoding (17-083r2, with `topLeftCorner` and
   * `scaleDenominator`), which carries WMTS's well-known sets. Its
   * reference system must be Web Mercator (EPSG:3857) or geographic
   * (EPSG:4326, CRS84); EPSG:4326's corners are read latitude first unless
   * `orderedAxes` says otherwise. Matrices are its levels, coarsest first.
   * Each must start at 180° west: longitudes aren't wrapped, so a set
   * centered elsewhere (on the Pacific, say) would draw nothing west of its
   * origin, and it is refused instead. Throws, saying why, for anything
   * else.
   */
  static fromTileMatrixSet(json: unknown): TilingScheme {
    const set = json as TileMatrixSetJson;
    const crs = crsName(set.crs ?? set.supportedCRS);
    const projection = projectionOf(crs);
    if (!projection) {
      throw new Error(
        `tile matrix set ${set.id ?? set.identifier ?? ""}: reference system ${crs || "(none)"} is not Web Mercator or geographic`,
      );
    }
    const latitudeFirst = latitudeFirstOf(crs, set.orderedAxes);
    const list = set.tileMatrices ?? set.tileMatrix ?? [];
    if (list.length === 0) {
      throw new Error("tile matrix set: no tile matrices");
    }
    const matrices = list
      .map((m) => matrixFrom(m, projection, latitudeFirst))
      .sort((a, b) => b.tileWidth - a.tileWidth);
    return new TilingScheme(
      projection,
      String(set.id ?? set.identifier ?? ""),
      crs,
      matrices,
    );
  }

  /** How many levels it has. */
  get levels(): number {
    return this.quad ? QUAD_LEVELS : this.matrices.length;
  }

  /** Whether it is one of the built-in quadtrees (`webMercator`, `geographic`). */
  get quadtree(): boolean {
    return this.quad !== undefined;
  }

  /** Level `level`'s matrix; throws past its levels. */
  matrix(level: number): TileMatrix {
    if (!Number.isInteger(level) || level < 0 || level >= this.levels) {
      throw new RangeError(
        `${this.id}: no level ${level} (it has ${this.levels})`,
      );
    }
    if (!this.quad) {
      return this.matrices[level]!;
    }
    const n = 2 ** level;
    const geographic = this.quad === "geographic";
    const size = geographic ? Math.PI / n : (2 * Math.PI) / n;
    return {
      id: String(level),
      west: -Math.PI,
      north: geographic ? Math.PI / 2 : Math.PI,
      tileWidth: size,
      tileHeight: size,
      columns: geographic ? 2 * n : n,
      rows: n,
    };
  }

  /** Tiles across at `level`. */
  columns(level: number): number {
    return this.quad
      ? 2 ** level * (this.quad === "geographic" ? 2 : 1)
      : this.matrix(level).columns;
  }

  /** Tiles down at `level`. */
  rows(level: number): number {
    return this.quad ? 2 ** level : this.matrix(level).rows;
  }

  /** Longitude (radians) of column `x`'s west edge at `level`. */
  tileWest(x: number, level: number): number {
    if (this.quad) {
      return (x / this.columns(level)) * 2 * Math.PI - Math.PI;
    }
    const m = this.matrix(level);
    return m.west + x * m.tileWidth;
  }

  /** A tile's width in longitude at `level`, radians. */
  tileWidth(level: number): number {
    if (this.quad) {
      return (2 * Math.PI) / this.columns(level);
    }
    return this.matrix(level).tileWidth;
  }

  /** The column, with its fraction, that `longitude` (radians) falls in at `level`. */
  column(longitude: number, level: number): number {
    if (this.quad) {
      return ((longitude + Math.PI) / (2 * Math.PI)) * this.columns(level);
    }
    const m = this.matrix(level);
    return (longitude - m.west) / m.tileWidth;
  }

  /**
   * The row, with its fraction, that `latitude` (radians) falls in at
   * `level`, counted from the north. Web Mercator clamps it to its limit.
   */
  row(latitude: number, level: number): number {
    if (this.quad === "webMercator") {
      return mercatorY(latitude) * 2 ** level;
    }
    if (this.quad === "geographic") {
      return ((Math.PI / 2 - latitude) / Math.PI) * 2 ** level;
    }
    const m = this.matrix(level);
    return (m.north - this.northing(latitude)) / m.tileHeight;
  }

  /** A tile's extent, radians; latitudes clamped to the poles. */
  tileRectangle(x: number, y: number, level: number): Rectangle {
    const m = this.matrix(level);
    const west = this.tileWest(x, level);
    return {
      west,
      east: west + this.tileWidth(level),
      north: this.latitude(m.north - y * m.tileHeight),
      south: this.latitude(m.north - (y + 1) * m.tileHeight),
    };
  }

  /**
   * A tile's extent in its reference system's units, for a bounding-box
   * request (WMS `GetMap`'s `BBOX`, OGC API Maps' `bbox`): meters for Web
   * Mercator, degrees for geographic, longitude first. A request whose
   * axis order is the reference system's own (WMS 1.3 with EPSG:4326:
   * latitude first) swaps them itself.
   */
  tileBounds(x: number, y: number, level: number): TileBounds {
    const m = this.matrix(level);
    const west = this.tileWest(x, level);
    const east = west + this.tileWidth(level);
    const north = m.north - y * m.tileHeight;
    const south = north - m.tileHeight;
    const scale = this.projection === "webMercator" ? RADIUS : 1 / DEG;
    return {
      minX: west * scale,
      minY: south * scale,
      maxX: east * scale,
      maxY: north * scale,
    };
  }

  /**
   * The tiles at `level` that cover `rectangle` (radians): the first and
   * last column and row, within the matrix; undefined when none does.
   */
  tileRange(
    rectangle: Rectangle,
    level: number,
  ): [x0: number, x1: number, y0: number, y1: number] | undefined {
    const columns = this.columns(level);
    const rows = this.rows(level);
    const x0 = Math.max(Math.floor(this.column(rectangle.west, level)), 0);
    const x1 = Math.min(
      Math.ceil(this.column(rectangle.east, level)) - 1,
      columns - 1,
    );
    const y0 = Math.max(Math.floor(this.row(rectangle.north, level)), 0);
    const y1 = Math.min(
      Math.ceil(this.row(rectangle.south, level)) - 1,
      rows - 1,
    );
    return x0 > x1 || y0 > y1 ? undefined : [x0, x1, y0, y1];
  }

  /**
   * The tile one level up that holds this one's center: its quadtree
   * parent in the built-ins. In a matrix set whose levels don't nest, that
   * tile may not cover all of this one, so while it stands in for it the
   * base color can show at the edges.
   */
  parent(x: number, y: number, level: number): [number, number] {
    if (this.quad) {
      return [x >> 1, y >> 1];
    }
    const m = this.matrix(level);
    const longitude = m.west + (x + 0.5) * m.tileWidth;
    const northing = m.north - (y + 0.5) * m.tileHeight;
    const up = this.matrix(level - 1);
    return [
      clamp(Math.floor((longitude - up.west) / up.tileWidth), up.columns - 1),
      clamp(Math.floor((up.north - northing) / up.tileHeight), up.rows - 1),
    ];
  }

  /**
   * 1.x `ImageryLayer`'s level choice: the level whose texel spacing (on
   * the ground, at `latitude`, the latitude of the area nearest the
   * equator) best matches `spacing` meters. Web Mercator's texels shrink
   * with the cosine of the latitude; geographic ones are taken at the
   * equator's width. `tileSize` is a tile's width in pixels where the
   * matrix doesn't say. Not clamped to a source's levels.
   */
  levelFor(spacing: number, latitude: number, tileSize: number): number {
    const factor = this.projection === "webMercator" ? Math.cos(latitude) : 1;
    if (this.quad) {
      const levelZeroTiles = this.quad === "webMercator" ? 1 : 2;
      const levelZeroSpacing =
        (RADIUS * 2 * Math.PI * factor) / (tileSize * levelZeroTiles);
      return Math.round(Math.log2(levelZeroSpacing / spacing));
    }
    let best = 0;
    let bestMiss = Infinity;
    this.matrices.forEach((m, level) => {
      const texel =
        (m.tileWidth * RADIUS * factor) / (m.pixelWidth ?? tileSize);
      const miss = Math.abs(Math.log2(texel / spacing));
      // Ties go to the finer level, as rounding does in the quadtrees.
      if (miss <= bestMiss) {
        best = level;
        bestMiss = miss;
      }
    });
    return best;
  }

  /** Northing of `latitude` (radians), as the module's header defines it. */
  private northing(latitude: number): number {
    if (this.projection === "geographic") {
      return latitude;
    }
    const lat = Math.min(Math.max(latitude, -MAX_LATITUDE), MAX_LATITUDE);
    return Math.log(Math.tan(Math.PI / 4 + lat / 2));
  }

  /** Latitude (radians) of a northing, within the poles. */
  private latitude(northing: number): number {
    const latitude =
      this.projection === "geographic"
        ? northing
        : Math.atan(Math.sinh(northing));
    return Math.min(Math.max(latitude, -Math.PI / 2), Math.PI / 2);
  }
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max);
}

/** A tile matrix set as JSON (17-083r4, with 17-083r2's names). */
interface TileMatrixSetJson {
  id?: string;
  identifier?: string;
  crs?: unknown;
  supportedCRS?: unknown;
  orderedAxes?: string[];
  tileMatrices?: TileMatrixJson[];
  tileMatrix?: TileMatrixJson[];
}

interface TileMatrixJson {
  id?: string;
  identifier?: string;
  cellSize?: number;
  scaleDenominator?: number;
  cornerOfOrigin?: string;
  pointOfOrigin?: [number, number];
  topLeftCorner?: [number, number];
  tileWidth?: number;
  tileHeight?: number;
  matrixWidth?: number;
  matrixHeight?: number;
  variableMatrixWidths?: unknown[];
}

/**
 * A reference system's name: a URI or URN (`…/EPSG/0/3857`,
 * `urn:ogc:def:crs:EPSG::4326`) or a `{ uri }` object, as given.
 */
function crsName(crs: unknown): string {
  if (typeof crs === "string") {
    return crs;
  }
  if (crs && typeof crs === "object" && "uri" in crs) {
    return String((crs as { uri: unknown }).uri);
  }
  return "";
}

function projectionOf(crs: string): TileProjection | undefined {
  if (/(?:^|\D)(?:3857|900913)$/.test(crs)) {
    return "webMercator";
  }
  if (/(?:^|\D)4326$/.test(crs) || /CRS:?84$/i.test(crs)) {
    return "geographic";
  }
  return undefined;
}

/** EPSG:4326 lists latitude first, unless the set's `orderedAxes` says otherwise. */
function latitudeFirstOf(crs: string, axes: string[] | undefined): boolean {
  if (axes && axes.length > 0) {
    return /^(?:lat|latitude|y|n|north(?:ing)?)$/i.test(axes[0]!.trim());
  }
  return /(?:^|\D)4326$/.test(crs);
}

function matrixFrom(
  m: TileMatrixJson,
  projection: TileProjection,
  latitudeFirst: boolean,
): TileMatrix {
  const id = String(m.id ?? m.identifier ?? "");
  const where = `tile matrix ${id}`;
  if (m.variableMatrixWidths && m.variableMatrixWidths.length > 0) {
    throw new Error(`${where}: variable matrix widths are not supported`);
  }
  if (m.cornerOfOrigin !== undefined && m.cornerOfOrigin !== "topLeft") {
    throw new Error(
      `${where}: corner of origin ${m.cornerOfOrigin} is not supported`,
    );
  }
  const origin = m.pointOfOrigin ?? m.topLeftCorner;
  const pixelWidth = m.tileWidth ?? 256;
  const pixelHeight = m.tileHeight ?? pixelWidth;
  const columns = m.matrixWidth;
  const rows = m.matrixHeight;
  if (
    !origin ||
    origin.length < 2 ||
    !(Number(columns) > 0) ||
    !(Number(rows) > 0)
  ) {
    throw new Error(`${where}: no origin or no size`);
  }
  // Units per radian: meters over the radius, or degrees.
  const perRadian = projection === "webMercator" ? RADIUS : 1 / DEG;
  // A pixel's size in the reference system's units.
  const cell =
    m.cellSize ??
    (m.scaleDenominator !== undefined
      ? (m.scaleDenominator * STANDARD_PIXEL) /
        (projection === "webMercator" ? 1 : RADIUS * DEG)
      : undefined);
  if (!(Number(cell) > 0)) {
    throw new Error(`${where}: no cell size or scale denominator`);
  }
  const [first, second] = origin;
  const x = latitudeFirst ? second : first;
  const y = latitudeFirst ? first : second;
  const west = x / perRadian;
  if (Math.abs(west + Math.PI) > 1e-9) {
    throw new Error(
      `${where}: its origin is at ${+(west / DEG).toFixed(6)}° longitude; only sets that start at 180° west are drawn`,
    );
  }
  return {
    id,
    west,
    north: y / perRadian,
    tileWidth: (pixelWidth * cell!) / perRadian,
    tileHeight: (pixelHeight * cell!) / perRadian,
    columns: Number(columns),
    rows: Number(rows),
    pixelWidth,
  };
}
