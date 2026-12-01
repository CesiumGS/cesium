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
import {
  childResource,
  composeUrl,
  fetchResource,
  RequestScope,
  rootResource,
  type ResourceRef,
  type ScopedFetch,
} from "../io/requestPath.ts";
import { httpError } from "../io/fetchFailure.ts";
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
   * A tile's own address: its identity and its origin's request window, and
   * what the engine fetches unless the provider has `fetchTile`. It carries
   * no credential: a key a service wants in the query is part of the
   * address as given, and authority that renews belongs in a `Credential`'s
   * headers.
   */
  tileUrl(x: number, y: number, level: number): string;
  /**
   * Fetches a tile itself. `fetch` is bound to the provider's request scope
   * (CS-1626: its credentials, inheritance, retry and timers); a provider's
   * own requests go through it. Aborting `signal` cancels it; the engine
   * stops waiting at once either way. A rejection, or anything but quantized
   * mesh's bytes (an `ArrayBuffer`), fails the tile. The worker then decodes
   * the bytes and makes no request of its own.
   */
  fetchTile?(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
    fetch: ScopedFetch,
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
  /**
   * The origins its tiles inherit `layer.json`'s query on: each `tiles`
   * entry's, since the list names its hosts as a template's `{s}` does.
   */
  private readonly tileHosts: ReadonlySet<string>;
  /** `layer.json`'s own address, without the root's query; tile templates resolve against it. */
  readonly url: string;
  /** The content's headers, bound to its root: tiles on another server get none. */
  readonly headers: Record<string, string> | undefined;

  private constructor(
    /** @internal `layer.json`'s resource, in the terrain's request scope. */
    readonly layer: ResourceRef,
    layerJson: QuantizedMeshLayer,
  ) {
    this.url = layer.address;
    this.headers = layer.scope.headers as Record<string, string> | undefined;
    this.templates = layerJson.tiles.map((t) =>
      t.replace("{version}", String(layerJson.version ?? "1.0.0")),
    );
    const hosts = new Set<string>();
    for (const template of this.templates) {
      try {
        const origin = new URL(template, layer.address).origin;
        if (origin !== "null") {
          hosts.add(origin);
        }
      } catch {
        // A template that doesn't parse names no host.
      }
    }
    this.tileHosts = hosts;
    const layer_ = layerJson;
    const ext: string[] = [];
    if (layer_.extensions?.includes("octvertexnormals")) {
      ext.push("octvertexnormals");
    }
    if (layer_.extensions?.includes("metadata")) {
      ext.push("metadata");
    }
    this.extensions = ext.join("-");
    const available = layer_.available ?? [];
    available.forEach((r, level) => this.addRanges(level, r));
    this.layerLevels = available.length;
    this.metadataAvailability = ext.includes("metadata")
      ? Number(layer_.metadataAvailability ?? 0)
      : 0;
    this.attributions = layer_.attribution
      ? [{ html: String(layer_.attribution), collapsible: true }]
      : [];
  }

  /**
   * Reads `layer.json` at `url`, with `headers` (plain or a `Credential`'s)
   * for it and the tiles on its origin. `url`'s query is the root's: its
   * tiles inherit it on `layer.json`'s origin and its `tiles` hosts.
   */
  static async fromUrl(
    url: string,
    options: {
      headers?: Record<string, string>;
      /**
       * @internal A request scope its opener made (`Engine.addTerrain`, the
       * Viewer's bridge), whose root is `layer.json`'s base; `url` is then
       * resolved against it as the root's child.
       */
      requestScope?: RequestScope;
    } = {},
  ): Promise<QuantizedMeshTerrain> {
    const scope =
      options.requestScope ??
      new RequestScope({
        root: url,
        ...(options.headers ? { headers: options.headers } : {}),
      });
    const root = rootResource(scope);
    const layerRef =
      options.requestScope && url !== root.address
        ? childResource(root, url)
        : root;
    const response = await fetchResource(layerRef, { kind: "terrain" });
    if (!response.ok || !response.bytes) {
      // The status stays data (CS-1704): the Viewer words its warning from it.
      throw httpError(response, `terrain layer.json: ${response.status}`);
    }
    const layer = JSON.parse(
      new TextDecoder().decode(response.bytes),
    ) as QuantizedMeshLayer;
    if (!String(layer.format ?? "").startsWith("quantized-mesh-1.")) {
      throw new Error(`terrain format "${layer.format}" is not supported`);
    }
    if (layer.projection && layer.projection !== "EPSG:4326") {
      throw new Error(
        `terrain projection ${layer.projection} is not supported`,
      );
    }
    return new QuantizedMeshTerrain(layerRef, layer);
  }

  /** @internal The terrain's request scope. */
  get scope(): RequestScope {
    return this.layer.scope;
  }

  /**
   * @internal What the terrain's identity is computed from: the root as
   * given when `layer.json` is the root, else `layer.json`'s own address,
   * so a base's query (ion's version) changes nothing, as before CS-1626.
   */
  get identityUrl(): string {
    return this.layer === this.layer.scope.resource
      ? composeUrl(this.layer)
      : this.layer.address;
  }

  /**
   * @internal A tile's resource: its own address (`tileUrl`), under
   * `layer.json`, inheriting on the `tiles` hosts.
   */
  tileResource(url: string): ResourceRef {
    return {
      scope: this.layer.scope,
      address: url,
      parent: this.layer,
      inheritsOn: this.tileHosts,
    };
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
    // By the URL standard against `layer.json`'s own address: the root's
    // query is added at send (`requestPath.ts`), never here.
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
