/**
 * The terrain provider seam (CS-810): where a globe's terrain tiles come
 * from, apart from how the globe streams them. A provider says which tiles
 * have data, addresses each (x, y, level), with y counted from the north as
 * imagery's are, and may fetch a tile itself. The globe's terrain source
 * (`TerrainSource`) makes the tiles a tileset of them, so they stream
 * through 3D Tiles' selection, requests and cache; the provider never sees
 * that.
 *
 * - **Tiling:** the geographic quadtree (`TilingScheme.geographic`), the
 *   one the globe's terrain tree has.
 * - **Formats:** quantized mesh, as Cesium World Terrain serves it
 *   (`QuantizedMeshTerrain`), or a grid of heights (`"heightmap"`), as a
 *   coverage service (OGC API Coverages, a WCS) answers a tile's bounding
 *   box (`TilingScheme.tileBounds`).
 * - **Requests and credentials** as imagery's (`ImageryProvider`): the
 *   engine fetches `tileUrl` through the fetch provider (CS-809) unless the
 *   provider has `fetchTile`; `headers` may be a renewable `Credential`'s;
 *   `tileUrl` carries no secret.
 * - **Availability:** `available` answers for every tile. Quantized mesh's
 *   metadata extension, where a tile's content lists the availability
 *   below it, is `QuantizedMeshTerrain`'s own, not part of the seam.
 * - **Credits:** `attributions` show while the globe does, and
 *   `tileCredits` while each tile is drawn.
 */
import { bindToSource, engineFetch } from "../io/fetchProvider.ts";
import type { Attribution } from "../io/attribution.ts";
import type { TileRange } from "./quantizedMesh.ts";
import { TilingScheme } from "./TilingScheme.ts";

/**
 * A terrain tile a provider fetched itself (`TerrainProvider.fetchTile`).
 *
 * - `"quantized-mesh"`: the tile's bytes, as a quantized-mesh server sends
 *   them.
 * - `"heightmap"`: heights in meters above the WGS84 ellipsoid on a
 *   `width` by `height` grid over the tile's rectangle
 *   (`TilingScheme.tileRectangle`), its first and last rows and columns on
 *   the tile's edges, row by row from the north.
 */
export type TerrainTile =
  | { readonly format: "quantized-mesh"; readonly bytes: ArrayBuffer }
  | {
      readonly format: "heightmap";
      readonly width: number;
      readonly height: number;
      readonly heights: Float32Array;
    };

/** The formats a terrain provider's tiles come in. */
export type TerrainFormat = TerrainTile["format"];

export interface TerrainProvider {
  readonly name: string;
  /** How its tiles divide the globe: `TilingScheme.geographic`. */
  readonly tilingScheme: TilingScheme;
  /** What its tiles are, fetched by `tileUrl` or by `fetchTile`. */
  readonly format: TerrainFormat;
  /**
   * Level 0's geometric error, meters, halving per level. Default 1.x's
   * heightmap-equivalent (`LEVEL_ZERO_ERROR`).
   */
  readonly levelZeroError?: number;
  /**
   * Whether the tile has data. A tile without data is drawn from its
   * parent's surface.
   */
  available(x: number, y: number, level: number): boolean;
  /**
   * A tile's URL: its identity and its origin's request window, and what
   * the engine fetches unless the provider has `fetchTile`. It carries no
   * credential.
   */
  tileUrl(x: number, y: number, level: number): string;
  /**
   * Fetches a tile itself, through `FetchProvider.default` with `headers`.
   * Aborting `signal` cancels it; the engine stops waiting at once either
   * way. A rejection, or anything but quantized mesh's bytes (an
   * `ArrayBuffer`), fails the tile. The worker then decodes the bytes and
   * makes no request of its own.
   */
  fetchTile?(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<TerrainTile>;
  /**
   * Headers for the engine's requests for its tiles: a plain record or a
   * renewable `Credential`'s, sent to each tile URL's own origin, so to
   * every host the provider's own URLs name (and on redirects only as the
   * fetch provider allows), or only to the `Credential`'s `origins`.
   */
  readonly headers?: Record<string, string>;
  /** Required on-screen credits: the globe's, while it is shown. */
  readonly attributions: Attribution[];
  /**
   * Data credits for one tile, where they vary by place: listed while the
   * tile is drawn (`Tileset3D.credits`).
   */
  tileCredits?(x: number, y: number, level: number): string[];
}

/**
 * Quantized-mesh terrain from a `layer.json` (Cesium World Terrain and
 * compatible servers): its tile templates, its extensions, and its
 * availability, from `layer.json` and from each tile's metadata where the
 * layer lists it there.
 */
export class QuantizedMeshTerrain implements TerrainProvider {
  readonly tilingScheme = TilingScheme.geographic;
  readonly format = "quantized-mesh" as const;
  readonly name = "quantized-mesh terrain";
  readonly attributions: Attribution[];
  /** Available tile ranges per level (TMS rows, from the south). */
  private readonly ranges: TileRange[][] = [];
  /** Levels `layer.json` lists availability for. */
  private readonly layerLevels: number;
  /** Levels per metadata tile (0: availability is all in layer.json). */
  private readonly metadataAvailability: number;
  private readonly templates: string[];
  private readonly extensions: string;

  private constructor(
    /** The `layer.json`'s URL; tile templates resolve against it. */
    readonly url: string,
    /** Bound to `url` (`bindToSource`): tiles on another server get none. */
    readonly headers: Record<string, string> | undefined,
    layer: QuantizedMeshLayer,
  ) {
    this.templates = layer.tiles.map((t) =>
      t.replace("{version}", String(layer.version ?? "1.0.0")),
    );
    const ext: string[] = [];
    if (layer.extensions?.includes("octvertexnormals")) {
      ext.push("octvertexnormals");
    }
    if (layer.extensions?.includes("metadata")) {
      ext.push("metadata");
    }
    this.extensions = ext.join("-");
    const available = layer.available ?? [];
    available.forEach((r, level) => this.addRanges(level, r));
    this.layerLevels = available.length;
    this.metadataAvailability = ext.includes("metadata")
      ? Number(layer.metadataAvailability ?? 0)
      : 0;
    this.attributions = layer.attribution
      ? [{ html: String(layer.attribution), collapsible: true }]
      : [];
  }

  /**
   * Reads `layer.json` at `url`, with `headers` (plain or a `Credential`'s)
   * for it and the tiles on its origin.
   */
  static async fromUrl(
    url: string,
    options: { headers?: Record<string, string> } = {},
  ): Promise<QuantizedMeshTerrain> {
    // Tiles `layer.json` places on another server get none of them.
    const headers = bindToSource(options.headers, url);
    const response = await engineFetch(url, { kind: "terrain", headers });
    if (!response.ok) {
      throw new Error(`terrain layer.json: ${response.status}`);
    }
    const layer = (await response.json()) as QuantizedMeshLayer;
    if (!String(layer.format ?? "").startsWith("quantized-mesh-1.")) {
      throw new Error(`terrain format "${layer.format}" is not supported`);
    }
    if (layer.projection && layer.projection !== "EPSG:4326") {
      throw new Error(
        `terrain projection ${layer.projection} is not supported`,
      );
    }
    return new QuantizedMeshTerrain(url, headers, layer);
  }

  available(x: number, y: number, level: number): boolean {
    const row = tmsRow(y, level);
    return (this.ranges[level] ?? []).some(
      (r) => x >= r.startX && x <= r.endX && row >= r.startY && row <= r.endY,
    );
  }

  /**
   * @internal The level whose tiles' metadata lists the availability of
   * `level` (an ancestor's), so tiles wait for it to load before refining
   * there; undefined where `layer.json` lists it.
   */
  availabilityListedAt(level: number): number | undefined {
    const per = this.metadataAvailability;
    if (per === 0 || level < this.layerLevels) {
      return undefined;
    }
    return Math.floor((level - 1) / per) * per;
  }

  /**
   * @internal The availability a decoded tile at `level - 1` listed in its
   * metadata for `level` and below: one list of ranges per level, in TMS
   * rows, counted from the south, as quantized mesh writes them.
   */
  listedAvailability(level: number, ranges: readonly TileRange[][]): void {
    ranges.forEach((r, i) => this.addRanges(level + i, r));
  }

  tileUrl(x: number, y: number, level: number): string {
    const row = tmsRow(y, level);
    const template = this.templates[(x + row + level) % this.templates.length]!;
    const path = template
      .replace("{z}", String(level))
      .replace("{x}", String(x))
      .replace("{y}", String(row));
    const url = new URL(path, this.url);
    if (this.extensions) {
      url.searchParams.set("extensions", this.extensions);
    }
    return url.toString();
  }

  private addRanges(level: number, ranges: readonly TileRange[]): void {
    (this.ranges[level] ??= []).push(...ranges);
  }
}

/** A `layer.json`'s fields read here. */
interface QuantizedMeshLayer {
  tiles: string[];
  format?: string;
  version?: string;
  projection?: string;
  extensions?: string[];
  available?: TileRange[][];
  metadataAvailability?: number;
  attribution?: string;
}

/** A row counted from the north as TMS counts it, from the south, in the geographic quadtree. */
function tmsRow(y: number, level: number): number {
  return 2 ** level - 1 - y;
}
