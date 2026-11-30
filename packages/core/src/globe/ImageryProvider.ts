/**
 * The imagery provider seam (CS-810): where a globe's imagery tiles come
 * from. A provider names its tiling scheme and its levels, addresses each
 * tile (x, y, level), with y counted from the north, and may fetch the
 * tile itself. The globe composites whatever it gets (`GlobeImagery`).
 *
 * - **Tiling:** any `TilingScheme`: the two built-in quadtrees, or an OGC
 *   tile matrix set in Web Mercator or geographic coordinates (a WMTS
 *   service's, OGC API Tiles'). Its `tileBounds` gives a tile's bounding
 *   box for services that take one (WMS `GetMap`, OGC API Maps).
 * - **Requests:** the engine fetches `tileUrl` through the fetch provider
 *   (CS-809) and decodes it in a worker; a provider that has to make the
 *   request itself (a signed request, a body to post, several requests per
 *   tile, an image it draws) implements `fetchTile`, and makes its requests
 *   through `FetchProvider.default` so the host's proxies, origin rules and
 *   hooks apply to them.
 * - **Credentials:** `headers` may be a renewable `Credential`'s: each
 *   request reads its current values, a 401 renews it once, and rotating it
 *   changes the token without reloading the imagery. A key or a session
 *   token a service wants in the query goes in the `Credential`'s `query`,
 *   never in `tileUrl`: the URL is the tile's identity (its cache key, its
 *   origin's request window, what diagnostics show), so it must carry no
 *   secret.
 * - **Credits:** `attributions` must show while the imagery does; a
 *   provider whose data credits vary by place (Bing's imagery providers)
 *   also gives `tileCredits` for each tile drawn.
 *
 * The providers ion resolves (its own tiles, Bing through ion) live in
 * ion's module (`@cesium/ion`, CS-269); further providers (WMS, WMTS, ArcGIS, Google's
 * and Azure's map tiles) are CS-279's, each its own module on this seam.
 */
import type { Attribution } from "../io/attribution.ts";
import { TilingScheme } from "./TilingScheme.ts";

/**
 * A tile `fetchTile` got: encoded image bytes (PNG, JPEG, WebP), decoded
 * in a worker, or an image already decoded.
 */
export type ImageryTile = ArrayBuffer | Blob | ImageBitmap;

export interface ImageryProvider {
  readonly name: string;
  /** How its tiles divide the globe. */
  readonly tilingScheme: TilingScheme;
  readonly minimumLevel: number;
  readonly maximumLevel: number;
  /**
   * Tile width and height in pixels, for the level choice where the tiling
   * scheme doesn't say.
   */
  readonly tileSize: number;
  /**
   * A tile's URL: its identity and its origin (the request window it is
   * fetched in), and what the engine fetches unless the provider has
   * `fetchTile`. It must carry no credential: those go in `headers` (a
   * `Credential`'s headers or query parameters), added when the request
   * is sent.
   */
  tileUrl(x: number, y: number, level: number): string;
  /**
   * Fetches a tile itself, in place of the engine's request for
   * `tileUrl`: its bytes or its image, or undefined where the provider has
   * no imagery (the globe uses the nearest ancestor's). Aborting `signal`
   * cancels it; the engine stops waiting at once either way. Requests go
   * through `FetchProvider.default`, with `headers` (so a `Credential`
   * renews on a 401). A rejection fails the tile, as a failed request does,
   * and so does anything but bytes or an image with a size. The engine
   * takes an `ImageBitmap` it is given and closes it when it is done, or at
   * once if the tile was canceled: return a new one each time, never one
   * the provider keeps.
   */
  fetchTile?(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<ImageryTile | undefined>;
  /**
   * Headers for the engine's requests for its tiles: a plain record, or a
   * renewable `Credential`'s `headers` (its query parameters go with
   * them). Sent to each tile URL's own origin, so to every host the
   * provider's own URLs name (a template's `{s}` hosts among them), and on
   * redirects only as the fetch provider allows; or only to the
   * `Credential`'s `origins`.
   */
  readonly headers?: Record<string, string>;
  /** Required on-screen credits (provider logos, a resolver's). */
  readonly attributions: Attribution[];
  /**
   * Data credits for one tile (1.x `getTileCredits`): the imagery
   * providers whose coverage includes it.
   */
  tileCredits?(x: number, y: number, level: number): string[];
}

/**
 * Tiles from a URL template. Tags, each replaced once:
 *
 * - `{x}`, `{y}` (rows from the north), `{z}` (the level) and `{s}` (a
 *   subdomain);
 * - `{reverseY}`: the row counted from the south (TMS);
 * - `{tileMatrix}`: the level's matrix name in the tiling scheme (WMTS's
 *   `TileMatrix`), the level itself in the built-in quadtrees;
 * - `{bbox}`: the tile's bounding box, `minX,minY,maxX,maxY` in the
 *   tiling scheme's units (`TilingScheme.tileBounds`), always easting
 *   (longitude) first, for WMS `GetMap` and OGC API Maps; `{width}` and
 *   `{height}`: the tile size in pixels. WMS 1.3 with `CRS=EPSG:4326` wants
 *   latitude first: name `CRS=CRS:84` (or use WMS 1.1.1's `SRS=EPSG:4326`),
 *   whose order this is.
 *
 * Web Mercator unless `tilingScheme` says otherwise. A key the service
 * wants belongs in a `Credential` given as `headers`, not in the template.
 */
export class UrlTemplateImagery implements ImageryProvider {
  readonly tilingScheme: TilingScheme;
  readonly tileSize: number;
  readonly minimumLevel: number;
  readonly maximumLevel: number;
  readonly attributions: Attribution[];
  readonly headers?: Record<string, string>;

  constructor(
    readonly name: string,
    private readonly template: string,
    options: {
      subdomains?: string[];
      minimumLevel?: number;
      maximumLevel?: number;
      tileSize?: number;
      credit?: string;
      tilingScheme?: TilingScheme;
      /** Headers, or a renewable `Credential`'s (`ImageryProvider.headers`). */
      headers?: Record<string, string>;
    } = {},
  ) {
    this.subdomains = options.subdomains ?? [];
    this.tilingScheme = options.tilingScheme ?? TilingScheme.webMercator;
    this.minimumLevel = options.minimumLevel ?? 0;
    this.maximumLevel =
      options.maximumLevel ?? Math.min(19, this.tilingScheme.levels - 1);
    this.tileSize = options.tileSize ?? 256;
    this.attributions = options.credit
      ? [{ html: options.credit, collapsible: false }]
      : [];
    if (options.headers) {
      this.headers = options.headers;
    }
  }

  private readonly subdomains: string[];

  tileUrl(x: number, y: number, level: number): string {
    const s = this.subdomains.length
      ? this.subdomains[(x + y + level) % this.subdomains.length]!
      : "";
    let url = this.template
      .replace("{x}", String(x))
      .replace("{y}", String(y))
      .replace("{z}", String(level))
      .replace("{s}", s);
    // The other tags cost a lookup in the scheme: only when present.
    if (url.includes("{reverseY}")) {
      url = url.replace(
        "{reverseY}",
        String(this.tilingScheme.rows(level) - 1 - y),
      );
    }
    if (url.includes("{tileMatrix}")) {
      url = url.replace("{tileMatrix}", this.tilingScheme.matrix(level).id);
    }
    if (url.includes("{bbox}")) {
      const b = this.tilingScheme.tileBounds(x, y, level);
      url = url.replace("{bbox}", `${b.minX},${b.minY},${b.maxX},${b.maxY}`);
    }
    return url
      .replace("{width}", String(this.tileSize))
      .replace("{height}", String(this.tileSize));
  }
}
