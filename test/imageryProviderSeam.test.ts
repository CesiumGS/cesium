// The imagery provider seam (CS-810): a sample provider on a non-XYZ tiling
// scheme (a WMTS tile matrix set read from a fixture) that fetches its own
// tiles with a renewable credential, composited by `GlobeImagery`; and a
// planted token that reaches the server but never a tile's URL, a cache
// key, a worker's payload, a hook, a log or an error. Every token here is
// a fake.
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GlobeImagery } from "../packages/core/src/globe/GlobeImagery.ts";
import {
  UrlTemplateImagery,
  type ImageryProvider,
  type ImageryTile,
} from "../packages/core/src/globe/ImageryProvider.ts";
import { BingImagery } from "../packages/core/src/globe/ionImagery.ts";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";
import {
  Credential,
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import type { Attribution } from "../packages/core/src/io/ion.ts";
import type { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import type { RequestScheduler } from "../packages/core/src/streaming/RequestScheduler.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import { fakeDevice, installGpuGlobals } from "./fakeGpu.ts";
import { fakeWorld, imageryOn } from "./sliceFakes.ts";

const PLANTED = "planted-key-5d1e";
const ROTATED = "rotated-key-90ab";
const DEG = Math.PI / 180;

const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/tileMatrixSets/geographic512.json", import.meta.url),
    "utf8",
  ),
) as unknown;

/**
 * The sample provider: WMTS's key-value GetTile on the fixture's matrix
 * set, a key that a 401 renews, fetched by the provider itself.
 */
class SampleWmtsImagery implements ImageryProvider {
  readonly name = "sample WMTS";
  readonly tilingScheme = TilingScheme.fromTileMatrixSet(fixture);
  readonly minimumLevel = 0;
  readonly maximumLevel = 3;
  readonly tileSize = 512;
  readonly attributions: Attribution[] = [
    { html: "Sample imagery", collapsible: false },
  ];
  readonly credential: Credential;
  /** Tiles asked for, as "level/x/y". */
  readonly asked: string[] = [];

  constructor(
    refresh: () => Promise<{ query: Record<string, string> } | undefined>,
  ) {
    this.credential = new Credential({ query: { key: PLANTED } }, { refresh });
  }

  get headers(): Record<string, string> {
    return this.credential.headers;
  }

  tileUrl(x: number, y: number, level: number): string {
    const url = new URL("https://wmts.test/wmts");
    url.searchParams.set("SERVICE", "WMTS");
    url.searchParams.set("REQUEST", "GetTile");
    url.searchParams.set("LAYER", "sample");
    url.searchParams.set("TILEMATRIXSET", this.tilingScheme.id);
    url.searchParams.set("TILEMATRIX", this.tilingScheme.matrix(level).id);
    url.searchParams.set("TILEROW", String(y));
    url.searchParams.set("TILECOL", String(x));
    return url.href;
  }

  async fetchTile(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<ImageryTile | undefined> {
    this.asked.push(`${level}/${x}/${y}`);
    const response = await FetchProvider.default.fetch(
      this.tileUrl(x, y, level),
      { kind: "imagery", headers: this.headers, signal },
    );
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`sample tile ${level}/${x}/${y}: ${response.status}`);
    }
    return response.arrayBuffer();
  }
}

/** Everything the fake server was sent, and the hook saw. */
interface Net {
  sent: string[];
  hooked: string[];
}

/**
 * Installs a provider whose transport refuses the planted key (401),
 * answers the rotated one with tile bytes, and has no tiles at level 3
 * (404), as a sparse service.
 */
function serve(): Net {
  const net: Net = { sent: [], hooked: [] };
  const transport: FetchTransport = async (url, init) => {
    net.sent.push(`${url} ${JSON.stringify(init?.headers ?? {})}`);
    const key = new URL(url).searchParams.get("key");
    if (key !== ROTATED) {
      return new Response(null, { status: 401 });
    }
    if (new URL(url).searchParams.get("TILEMATRIX") === "g3") {
      return new Response(null, { status: 404 });
    }
    return new Response(new Uint8Array([137, 80, 78, 71]));
  };
  FetchProvider.default = new FetchProvider({
    transport,
    onRequest: (request) => {
      net.hooked.push(`${request.url} ${JSON.stringify(request.headers)}`);
    },
  });
  return net;
}

/** Requests that always get a slot. */
const requests = {
  register: () => {},
  unregister: () => {},
  tryAcquire: () => true,
  canceled: () => {},
  release: () => {},
} as unknown as RequestScheduler;

/** Workers that record each payload and answer "no imagery here". */
function workers(payloads: Record<string, unknown>[]): WorkerPool {
  return {
    request: async (_type: string, payload: Record<string, unknown>) => {
      payloads.push(payload);
      return { bytes: 4, empty: true };
    },
  } as unknown as WorkerPool;
}

/** A terrain tile stand-in over `rectangle` (radians), at a level's error. */
function terrainTile(
  rectangle: { west: number; south: number; east: number; north: number },
  error: number,
): Tile {
  return {
    geometricError: error,
    globe: { level: 6, x: 0, y: 0, rectangle },
  } as unknown as Tile;
}

/** Lets requests, renewals and bodies settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

interface Internals {
  sources: Map<string, { state: string }>;
  job(tile: Tile): { level: number; tiles: [number, number][] };
  mapping(
    r: { west: number; south: number; east: number; north: number },
    x: number,
    y: number,
    level: number,
  ): { s0: number; ds: number; t: Float64Array };
}

/** Every string a value holds, flattened (for searching it for a token). */
function text(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v instanceof Map ? [...v.entries()] : v instanceof Blob ? "[blob]" : v,
  );
}

beforeAll(() => installGpuGlobals());

afterEach(() => {
  FetchProvider.default = new FetchProvider();
  vi.restoreAllMocks();
});

describe("a provider on a WMTS tile matrix set", () => {
  // 10° to 50° east, 20° to 30° north: the fixture's level 3 (texels of
  // 7.8 km at the equator) for an error of 8 km.
  const rectangle = {
    west: 10 * DEG,
    east: 50 * DEG,
    south: 20 * DEG,
    north: 30 * DEG,
  };

  it("is composited from its own matrices: the tiles over a terrain tile, and their texels", () => {
    const provider = new SampleWmtsImagery(async () => undefined);
    const imagery = new GlobeImagery(
      imageryOn(fakeDevice({}), fakeWorld()),
      fakeWorld(),
      provider,
      requests,
      workers([]),
    );
    const internals = imagery as unknown as Internals;
    const tile = terrainTile(rectangle, 8000);
    const job = internals.job(tile);
    expect(job.level).toBe(3);
    expect(job.tiles).toEqual([
      [5, 1],
      [6, 1],
    ]);
    // Each destination texel samples its own longitude and latitude in the
    // source tile, whose 36° columns and rows aren't a quadtree's.
    const scheme = provider.tilingScheme;
    const mapping = internals.mapping(rectangle, 6, 1, 3);
    const size = imagery.size;
    for (const i of [0, 100, size - 1]) {
      const longitude =
        rectangle.west + ((i + 0.5) / size) * (rectangle.east - rectangle.west);
      expect(mapping.s0 + (i + 0.5) * mapping.ds).toBeCloseTo(
        scheme.column(longitude, 3) - 6,
        12,
      );
    }
    const latitude =
      rectangle.north - (0.5 / size) * (rectangle.north - rectangle.south);
    expect(mapping.t[0]).toBeCloseTo(scheme.row(latitude, 3) - 1, 12);
  });

  it("fetches its own tiles, renews its key on a 401, and falls back to the tile its matrices name as parent", async () => {
    const net = serve();
    const payloads: Record<string, unknown>[] = [];
    let refreshes = 0;
    const provider = new SampleWmtsImagery(async () => {
      refreshes++;
      return { query: { key: ROTATED } };
    });
    const imagery = new GlobeImagery(
      imageryOn(fakeDevice({}), fakeWorld()),
      fakeWorld(),
      provider,
      requests,
      workers(payloads),
    );
    const internals = imagery as unknown as Internals;
    const tile = terrainTile(rectangle, 8000);
    imagery.update(new Map([[tile, 0]]));
    await settle();
    // Level 3 has none (404): each source is empty, and the next update
    // asks for its parent in level 2's 72° grid.
    expect(provider.asked).toEqual(["3/5/1", "3/6/1"]);
    expect(internals.sources.get("3/5/1")?.state).toBe("empty");
    imagery.update(new Map([[tile, 0]]));
    await settle();
    expect(provider.asked.slice(2)).toEqual(["2/2/0", "2/3/0"]);
    // Their bytes went to a worker to decode, with no URL and no headers.
    expect(payloads).toHaveLength(2);
    for (const payload of payloads) {
      expect(Object.keys(payload)).toEqual(["body"]);
      expect(payload.body).toBeInstanceOf(Blob);
    }
    // One refresh for the requests the planted key failed, then only the
    // rotated key.
    expect(refreshes).toBe(1);
    const planted = net.sent.filter((s) => s.includes(`key=${PLANTED}`));
    expect(planted.length).toBeGreaterThan(0);
    expect(net.sent.slice(planted.length).join("\n")).not.toContain(PLANTED);
    expect(net.sent.at(-1)).toContain(`key=${ROTATED}`);
  });
});

describe("a planted token", () => {
  it("reaches the server, and nothing else: no tile URL, cache key, worker payload, hook, log or error", async () => {
    const net = serve();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    }
    const payloads: Record<string, unknown>[] = [];
    const sample = new SampleWmtsImagery(async () => ({
      query: { key: ROTATED },
    }));
    // A template provider with the key as a credential: the engine fetches.
    const template = new UrlTemplateImagery(
      "template",
      "https://tiles.test/{z}/{x}/{y}.png",
      { headers: new Credential({ query: { key: PLANTED } }).headers },
    );
    const layers = [sample, template].map(
      (provider) =>
        new GlobeImagery(
          imageryOn(fakeDevice({}), fakeWorld()),
          fakeWorld(),
          provider,
          requests,
          workers(payloads),
        ),
    );
    const tile = terrainTile(
      { west: 10 * DEG, east: 50 * DEG, south: 20 * DEG, north: 30 * DEG },
      8000,
    );
    for (let i = 0; i < 3; i++) {
      for (const layer of layers) {
        layer.update(new Map([[tile, 0]]));
      }
      await settle();
    }
    // A provider whose refresh gives nothing: the 401 stands, and its
    // error says so without the key.
    const refused = new SampleWmtsImagery(async () => undefined);
    const error = await refused
      .fetchTile(0, 0, 0, new AbortController().signal)
      .then(
        () => undefined,
        (e: unknown) => e,
      );
    expect(String(error)).toContain("401");

    // The server got both keys: the credential works.
    expect(net.sent.join("\n")).toContain(PLANTED);
    expect(net.sent.join("\n")).toContain(ROTATED);
    // Nothing else did.
    const urls = [sample, template].flatMap((provider) =>
      [0, 1, 2, 3].map((level) => provider.tileUrl(0, 0, level)),
    );
    const everythingElse = text({
      urls,
      cacheKeys: layers.map((layer) => [
        ...(layer as unknown as Internals).sources.keys(),
      ]),
      payloads: payloads.map((p) => ({ ...p, headers: undefined })),
      hooked: net.hooked,
      logged,
      error: String(error),
      stats: layers.map((layer) => layer.stats),
    });
    expect(payloads.some((p) => typeof p.url === "string")).toBe(true);
    for (const token of [PLANTED, ROTATED]) {
      expect(everythingElse).not.toContain(token);
    }
  });

  it("Bing's key goes to its metadata request as a credential, never in a URL the engine keeps", async () => {
    const BING_KEY = "planted-bing-key-77c0";
    const ION_TOKEN = "planted-ion-token-1b2c";
    const sent: string[] = [];
    const hooked: string[] = [];
    FetchProvider.default = new FetchProvider({
      transport: async (url) => {
        sent.push(url);
        if (url.includes("/v1/assets/2/endpoint")) {
          return Response.json({
            type: "IMAGERY",
            externalType: "BING",
            options: {
              url: "https://dev.virtualearth.test/",
              key: BING_KEY,
              mapStyle: "Aerial",
            },
            attributions: [],
          });
        }
        return Response.json({
          resourceSets: [
            {
              resources: [
                {
                  imageUrl:
                    "https://ecn.{subdomain}.tiles.virtualearth.test/tiles/a{quadkey}.jpeg?g=1",
                  imageUrlSubdomains: ["t0"],
                  zoomMax: 19,
                  imageWidth: 256,
                },
              ],
            },
          ],
        });
      },
      onRequest: (request) => {
        hooked.push(request.url);
      },
    });
    const bing = await BingImagery.fromIon(2, { accessToken: ION_TOKEN });
    expect(bing.tilingScheme).toBe(TilingScheme.webMercator);
    const metadata = sent.find((url) => url.includes("Imagery/Metadata"))!;
    expect(new URL(metadata).searchParams.get("key")).toBe(BING_KEY);
    const kept = text({
      hooked,
      tile: bing.tileUrl(5, 9, 4),
      name: bing.name,
      attributions: bing.attributions,
    });
    expect(kept).not.toContain(BING_KEY);
    expect(kept).not.toContain(ION_TOKEN);
  });
});
