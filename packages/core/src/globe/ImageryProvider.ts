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
 * - **Requests:** the engine fetches `tileUrl` on the request path (CS-809,
 *   CS-1626) and decodes it in a worker; a provider that has to make the
 *   request itself (a signed request, a body to post, several requests per
 *   tile, an image it draws) implements `fetchTile`, and makes its requests
 *   through the `ScopedFetch` it is given, so the host's proxies, origin
 *   rules and hooks, and the provider's credentials, apply to them.
 * - **Credentials:** `headers` may be a renewable `Credential`'s: each
 *   request reads its current values, a 401 renews it once, and rotating it
 *   changes the token without reloading the imagery. A key a service wants
 *   in the query is part of the address as given (`tileUrl`, or a
 *   template's own text): it is sent as given and shown elided
 *   (`displayUrl`). Authority that renews belongs in a `Credential`'s
 *   headers.
 * - **Credits:** `attributions` must show while the imagery does; a
 *   provider whose data credits vary by place (Bing's imagery providers)
 *   also gives `tileCredits` for each tile drawn.
 *
 * The providers ion resolves (its own tiles, Bing through ion) live in
 * ion's module (`@cesium/ion`, CS-269); further providers (WMS, WMTS, ArcGIS, Google's
 * and Azure's map tiles) are CS-279's, each its own module on this seam.
 */
import { bindToHosts } from "../io/fetchProvider.ts";
import type { Attribution } from "../io/attribution.ts";
import {
  RequestScope,
  scopedFetch,
  type ResourceRef,
  type ScopedFetch,
} from "../io/requestPath.ts";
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
   * A tile's own address: its identity and its origin (the request window
   * it is fetched in), and what the engine fetches unless the provider has
   * `fetchTile`. A key a service wants in the query is part of it, as
   * given; authority that renews goes in `headers` (a `Credential`'s),
   * added when the request is sent.
   */
  tileUrl(x: number, y: number, level: number): string;
  /**
   * Fetches a tile itself, in place of the engine's request for
   * `tileUrl`: its bytes or its image, or undefined where the provider has
   * no imagery (the globe uses the nearest ancestor's). Aborting `signal`
   * cancels it; the engine stops waiting at once either way. Requests go
   * through `fetch`, bound to the provider's request scope (CS-1626), with
   * `headers` (so a `Credential` renews on a 401). A rejection fails the
   * tile, as a failed request does,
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
    fetch: ScopedFetch,
  ): Promise<ImageryTile | undefined>;
  /**
   * Headers for the engine's requests for its tiles: a plain record, or a
   * renewable `Credential`'s `headers`. Sent to each tile URL's own origin, so to every host the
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
 * wants in the query is part of the template as given: its tiles carry it,
 * byte for byte, and it is shown elided. Authority that renews belongs in a
 * `Credential` given as `headers`, which go only to the template's own
 * hosts (its `{s}` expansions). A template given by a parent resource (a
 * service's metadata, `parent`) inherits the parent's query on the parent's
 * origin, and on its own `{s}` hosts when its host has an `{s}`; a template
 * without `{s}` in its host, on another host, inherits nothing (CS-1626).
 * Its credentials are the parent's scope's: `headers` can't be combined
 * with `parent`.
 */
export class UrlTemplateImagery implements ImageryProvider {
  readonly tilingScheme: TilingScheme;
  readonly tileSize: number;
  readonly minimumLevel: number;
  readonly maximumLevel: number;
  readonly attributions: Attribution[];
  readonly headers?: Record<string, string>;
  /** @internal Its tiles' request scope: the parent's, else its own. */
  readonly requestScope: RequestScope;
  /** The resource that gave the template, if any. */
  private readonly parent: ResourceRef | undefined;
  /** The template's own hosts: its `{s}` expansions' origins. */
  private readonly hosts: ReadonlySet<string>;
  /** The origins its tiles inherit their parent's query on, beyond the parent's own: its `{s}` hosts, if its host has an `{s}`. */
  private readonly inheritsOn: ReadonlySet<string>;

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
      /**
       * @internal The resource that gave the template (a service's
       * metadata): its tiles are its children, in its scope.
       */
      parent?: ResourceRef;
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
    if (options.parent && options.headers) {
      throw new Error(
        `UrlTemplateImagery ${name}: headers can't be combined with a parent resource; the parent's scope holds the credentials`,
      );
    }
    this.hosts = templateHosts(template, this.subdomains, options.parent);
    // A template names its hosts only with an `{s}` in its authority (the
    // owner's rule): one without it, on another host, inherits nothing.
    this.inheritsOn = /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/?#]*\{s\}/i.test(template)
      ? this.hosts
      : new Set();
    this.parent = options.parent;
    // Bound to the template's own hosts, so a tile a hook moves elsewhere,
    // or a redirect off them, carries none (CS-966's rules).
    const headers = options.headers
      ? bindToHosts(options.headers, [...this.hosts])
      : undefined;
    if (headers) {
      this.headers = headers;
    }
    this.requestScope =
      options.parent?.scope ??
      new RequestScope({ ...(headers ? { headers } : {}) });
  }

  private readonly subdomains: string[];

  /** @internal A tile's resource: under its parent, inheriting on its hosts. */
  tileResource(x: number, y: number, level: number): ResourceRef {
    const url = this.tileUrl(x, y, level);
    return this.parent
      ? {
          scope: this.parent.scope,
          address: new URL(url, this.parent.address).href,
          parent: this.parent,
          inheritsOn: this.inheritsOn,
        }
      : { scope: this.requestScope, address: url, parent: undefined };
  }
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

/** The origins a template's `{s}` expansions name (resolved against `parent`). */
function templateHosts(
  template: string,
  subdomains: readonly string[],
  parent: ResourceRef | undefined,
): ReadonlySet<string> {
  const hosts = new Set<string>();
  for (const s of subdomains.length > 0 ? subdomains : [""]) {
    try {
      const origin = new URL(
        template.replace("{s}", s).replace(/\{[^}]*\}/g, "0"),
        parent?.address ?? globalThis.location?.href,
      ).origin;
      if (origin !== "null") {
        hosts.add(origin);
      }
    } catch {
      // A template that doesn't parse names no host.
    }
  }
  return hosts;
}

/**
 * @internal A provider on the request path (CS-1626): the engine's own
 * providers keep their tiles' resources; any other's tiles are sent in a
 * scope with no root and its `headers`, as before.
 */
interface ScopedImagery {
  readonly requestScope: RequestScope;
  tileResource(x: number, y: number, level: number): ResourceRef;
  /** A layer starts, and stops, using it: its scope is released with the last. */
  retain?(): void;
  release?(): void;
}

function isScoped(provider: object): provider is ScopedImagery {
  return (
    "requestScope" in provider &&
    provider.requestScope instanceof RequestScope &&
    typeof (provider as { tileResource?: unknown }).tileResource === "function"
  );
}

/**
 * @internal An imagery provider's requests: its tiles' resources and the
 * `ScopedFetch` its `fetchTile` gets. `owned` is the scope made here, for
 * a provider that keeps none; a provider that has one is retained while
 * this is used. `release` frees both, with its user's content.
 */
export class ImageryRequests {
  readonly scope: RequestScope;
  readonly owned: RequestScope | undefined;
  private scoped?: ScopedFetch;

  constructor(private readonly provider: ImageryProvider) {
    if (isScoped(provider)) {
      provider.retain?.();
      this.scope = provider.requestScope;
      this.owned = undefined;
    } else {
      this.scope = new RequestScope({
        ...(provider.headers ? { headers: provider.headers } : {}),
      });
      this.owned = this.scope;
    }
  }

  private released = false;

  /** Stops using the provider's scope, or releases the one made here. */
  release(): void {
    if (this.released) {
      return;
    }
    this.released = true;
    this.owned?.release();
    if (isScoped(this.provider)) {
      this.provider.release?.();
    }
  }

  /** A tile's resource. */
  tile(x: number, y: number, level: number): ResourceRef {
    return isScoped(this.provider)
      ? this.provider.tileResource(x, y, level)
      : {
          scope: this.scope,
          address: this.provider.tileUrl(x, y, level),
          parent: undefined,
        };
  }

  /** The fetch a provider's `fetchTile` makes its requests with. */
  get fetch(): ScopedFetch {
    return (this.scoped ??= scopedFetch(
      this.scope,
      "imagery",
      this.scope.resource,
    ));
  }
}
