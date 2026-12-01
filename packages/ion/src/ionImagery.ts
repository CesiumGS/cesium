/**
 * The imagery providers ion resolves: ion's own tiles (`IonTmsImagery`)
 * and Bing Maps through ion (`BingImagery`), on core's imagery provider
 * seam (`ImageryProvider`, CS-810). Moved out of core (CS-269); core knows
 * nothing of ion.
 */
import {
  TilingScheme,
  type Attribution,
  type ImageryProvider,
} from "@cesium/core";
import {
  childResource,
  engineFetch,
  fetchResource,
  httpError,
  RequestScope,
  rootResource,
  type ResourceRef,
} from "@cesium/core/internal";
import {
  ionAttributions,
  ionCredential,
  ionDefaults,
  ionEndpoint,
  type IonEndpoint,
} from "./ion.ts";
import bingLogoUrl from "./assets/bing_maps_credit.png";

/**
 * Imagery ion tiles and hosts itself (a Tile Map Service: rows counted from
 * the south), as `IonImageryProvider` reads it in 1.x: e.g. asset 3812,
 * NASA's Black Marble (the Earth at night, public domain), the `Viewer`'s
 * city lights. Web Mercator only.
 */
export class IonTmsImagery implements ImageryProvider {
  readonly tilingScheme = TilingScheme.webMercator;
  readonly minimumLevel = 0;

  /** The asset's credential's headers, bound to its root (`fromIon`). */
  readonly headers: Record<string, string>;

  /** The tile map's root, in ion's request scope (CS-1626). */
  private root: ResourceRef;
  /** The layers using it now: its scope is released with the last. */
  private users = 0;

  private constructor(
    readonly name: string,
    root: ResourceRef,
    private readonly extension: string,
    readonly maximumLevel: number,
    readonly tileSize: number,
    readonly attributions: Attribution[],
  ) {
    this.root = root;
    this.headers = root.scope.headers as Record<string, string>;
  }

  /**
   * @internal Its tiles' request scope: ion's, with no hook before CS-1618.
   * A scope released with its last layer is made again for the next one, so
   * a provider may be given to another globe.
   */
  get requestScope(): RequestScope {
    return this.live().scope;
  }

  /** @internal A tile's resource: under the tile map's root, inheriting its keys on its origin. */
  tileResource(x: number, y: number, level: number): ResourceRef {
    return childResource(this.live(), this.tilePath(x, y, level));
  }

  /** @internal A layer starts using it. */
  retain(): void {
    this.users++;
  }

  /** @internal A layer stops using it: the last one's release stops its pending requests. */
  release(): void {
    if (this.users > 0 && --this.users === 0) {
      this.root.scope.release();
    }
  }

  /** The root in a scope that isn't released: made again from the root as given. */
  private live(): ResourceRef {
    if (this.root.scope.signal.aborted) {
      const scope = new RequestScope({
        root: this.root.scope.root!,
        headers: this.headers,
      });
      this.root = rootResource(scope);
    }
    return this.root;
  }

  /**
   * The imagery behind an ion asset, resolved with the ion access token
   * (`ionDefaults` or `accessToken`); its tile map's levels and format.
   */
  static async fromIon(
    assetId: number,
    options: { accessToken?: string; server?: string } = {},
  ): Promise<IonTmsImagery> {
    const endpoint = await ionImageryEndpoint(assetId, options);
    if (endpoint.type !== "IMAGERY" || endpoint.externalType || !endpoint.url) {
      throw new Error(
        `ion asset ${assetId}: ${endpoint.externalType ?? endpoint.type} imagery is not ion's own tiles`,
      );
    }
    // ion's scope (CS-1626): the asset's root, keys as given, and its
    // credential, renewed on a 401 (fetchProvider.ts), so tiles keep
    // loading past the asset token's hour. Its tiles are the root's
    // children, so they inherit its keys on its origin.
    const scope = new RequestScope({
      root: endpoint.url,
      headers: ionCredential(assetId, options, endpoint).headers,
    });
    const root = rootResource(scope);
    const map = await fetchResource(
      childResource(root, "tilemapresource.xml"),
      { kind: "imagery" },
    );
    if (!map.ok || !map.bytes) {
      throw httpError(map, `ion asset ${assetId}: no tile map (${map.status})`);
    }
    const xml = new DOMParser().parseFromString(
      new TextDecoder().decode(map.bytes),
      "text/xml",
    );
    const srs = xml.querySelector("SRS")?.textContent ?? "";
    if (!/3857|900913/.test(srs)) {
      throw new Error(`ion asset ${assetId}: ${srs} tiles are not supported`);
    }
    const format = xml.querySelector("TileFormat");
    const levels = [...xml.querySelectorAll("TileSet")].map((t) =>
      Number(t.getAttribute("href")),
    );
    return new IonTmsImagery(
      `ion ${assetId}`,
      root,
      format?.getAttribute("extension") ?? "png",
      Math.max(...levels, 0),
      Number(format?.getAttribute("width") ?? 256),
      ionAttributions(endpoint),
    );
  }

  /** A tile's own address: the root's child, without the root's keys. */
  tileUrl(x: number, y: number, level: number): string {
    return new URL(this.tilePath(x, y, level), this.root.address).href;
  }

  private tilePath(x: number, y: number, level: number): string {
    // Rows counted from the south.
    const row = 2 ** level - 1 - y;
    return `${level}/${x}/${row}.${this.extension}`;
  }
}

/**
 * Bing Maps tiles (quadkeys), as ion serves its default imagery (asset 2).
 * Levels here are Web Mercator levels (one tile at level 0); Bing starts at
 * level 1, its quadkey length (1.x counts from there with 2×2 tiles).
 */
export class BingImagery implements ImageryProvider {
  readonly tilingScheme = TilingScheme.webMercator;
  readonly minimumLevel = 1;

  private constructor(
    readonly name: string,
    private readonly template: string,
    private readonly subdomains: string[],
    readonly maximumLevel: number,
    readonly tileSize: number,
    readonly attributions: Attribution[],
    private readonly providers: BingProvider[],
  ) {}

  /**
   * The Bing imagery behind an ion asset (default: 2, Bing Maps Aerial),
   * resolved with the ion access token (`ionDefaults` or `accessToken`).
   */
  static async fromIon(
    assetId = 2,
    options: { accessToken?: string; server?: string } = {},
  ): Promise<BingImagery> {
    const endpoint = await ionImageryEndpoint(assetId, options);
    if (endpoint.type !== "IMAGERY" || endpoint.externalType !== "BING") {
      throw new Error(
        `ion asset ${assetId}: ${endpoint.externalType ?? endpoint.type} imagery is not supported`,
      );
    }
    const { url, key, mapStyle = "Aerial" } = endpoint.options ?? {};
    if (!url || !key) {
      throw new Error(`ion asset ${assetId}: Bing endpoint without url or key`);
    }
    const metadata = new URL(`REST/v1/Imagery/Metadata/${mapStyle}`, url);
    metadata.searchParams.set("incl", "ImageryProviders");
    metadata.searchParams.set("uriScheme", "https");
    // The key is in the metadata URL as its endpoint gave it (CS-1626): a
    // scope-less endpoint request, shown only elided (`displayUrl`) and
    // stripped at a bare proxy. Its tile template has no parent, so its
    // tiles inherit nothing and carry no key.
    metadata.searchParams.set("key", key);
    const response = await engineFetch(metadata, { kind: "endpoint" });
    if (!response.ok) {
      throw httpError(
        response,
        `Bing metadata: request failed (${response.status})`,
      );
    }
    const meta = await response.json();
    const resource = meta.resourceSets?.[0]?.resources?.[0];
    if (!resource?.imageUrl) {
      throw new Error("Bing metadata: no imageUrl");
    }
    // ion's attributions and Bing's logo (1.x lists it in the credit
    // lightbox); the imagery providers are credited per tile drawn
    // (`tileCredits`).
    const attributions: Attribution[] = ionAttributions(endpoint);
    attributions.push({
      html: `<a href="https://www.microsoft.com/en-us/maps/bing-maps/product"><img src="${bingLogoUrl}" title="Bing Imagery"/></a>`,
      collapsible: true,
    });
    const providers: BingProvider[] = [];
    for (const p of (resource.imageryProviders ?? []) as Array<{
      attribution?: string;
      coverageAreas?: Array<{
        bbox: [number, number, number, number];
        zoomMin: number;
        zoomMax: number;
      }>;
    }>) {
      if (p.attribution) {
        providers.push({
          attribution: p.attribution,
          areas: (p.coverageAreas ?? []).map((a) => ({
            south: a.bbox[0] * DEG,
            west: a.bbox[1] * DEG,
            north: a.bbox[2] * DEG,
            east: a.bbox[3] * DEG,
            zoomMin: a.zoomMin,
            zoomMax: a.zoomMax,
          })),
        });
      }
    }
    return new BingImagery(
      `Bing Maps ${mapStyle}`,
      (resource.imageUrl as string).replace("{culture}", ""),
      resource.imageUrlSubdomains ?? [],
      resource.zoomMax ?? 21,
      resource.imageWidth ?? 256,
      attributions,
      providers,
    );
  }

  /**
   * 1.x BingMapsImageryProvider.getTileCredits: providers with a coverage
   * area that intersects the tile, at a zoom within its range (Bing zooms
   * start at 1 where Web Mercator levels start at 0).
   */
  tileCredits(x: number, y: number, level: number): string[] {
    const n = 2 ** level;
    const west = (x / n) * 2 * Math.PI - Math.PI;
    const east = ((x + 1) / n) * 2 * Math.PI - Math.PI;
    const north = mercatorLatitude(y / n);
    const south = mercatorLatitude((y + 1) / n);
    const zoom = level + 1;
    return this.providers
      .filter((p) =>
        p.areas.some(
          (a) =>
            zoom >= a.zoomMin &&
            zoom <= a.zoomMax &&
            a.west <= east &&
            a.east >= west &&
            a.south <= north &&
            a.north >= south,
        ),
      )
      .map((p) => p.attribution);
  }

  tileUrl(x: number, y: number, level: number): string {
    let quadkey = "";
    for (let i = level; i > 0; i--) {
      const mask = 1 << (i - 1);
      quadkey += ((x & mask ? 1 : 0) + (y & mask ? 2 : 0)).toString();
    }
    const s = this.subdomains.length
      ? this.subdomains[(x + y + level) % this.subdomains.length]!
      : "";
    const url = this.template
      .replace("{quadkey}", quadkey)
      .replace("{subdomain}", s);
    // n=z: Bing answers a tile it has no imagery for with an empty body
    // instead of its "no imagery" placeholder, so the globe uses the
    // parent's (as 1.x asks).
    return `${url}${url.includes("?") ? "&" : "?"}n=z`;
  }
}

const DEG = Math.PI / 180;

/** A Bing imagery provider and where (radians) and at which zooms it is. */
interface BingProvider {
  attribution: string;
  areas: Array<{
    west: number;
    south: number;
    east: number;
    north: number;
    zoomMin: number;
    zoomMax: number;
  }>;
}

/** Latitude (radians) of a Web Mercator y in [0, 1] from the north. */
function mercatorLatitude(y: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * y)));
}

/** An imagery asset's ion endpoint (its own message without a token). */
function ionImageryEndpoint(
  assetId: number,
  options: { accessToken?: string; server?: string },
): Promise<IonEndpoint> {
  if (!(options.accessToken ?? ionDefaults.accessToken)) {
    return Promise.reject(new Error(`ion asset ${assetId}: no access token`));
  }
  return ionEndpoint(assetId, options);
}
