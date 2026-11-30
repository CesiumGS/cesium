// The imagery provider seam (CS-810): a sample provider on a non-XYZ tiling
// scheme (a WMTS tile matrix set read from a fixture) that fetches its own
// tiles with a renewable credential, composited by `GlobeImagery`; and a
// planted token that reaches the server but never a tile's URL, a cache
// key, a worker's payload, a hook, a log or an error. Since CS-1626 a
// renewable credential is a header (`Credential.query` is gone), and a key
// a service wants in the query is part of its address as given. Every token
// here is a fake.
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GlobeImagery } from "../packages/core/src/globe/GlobeImagery.ts";
import {
  UrlTemplateImagery,
  type ImageryProvider,
  type ImageryTile,
} from "../packages/core/src/globe/ImageryProvider.ts";
import { BingImagery } from "../packages/ion/src/ionImagery.ts";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";
import type { ScopedFetch } from "../packages/core/src/io/requestPath.ts";
import {
  Credential,
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import type { Attribution } from "../packages/core/src/io/attribution.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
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
    refresh: () => Promise<{ headers: Record<string, string> } | undefined>,
  ) {
    this.credential = new Credential(
      { headers: { "X-Api-Key": PLANTED } },
      { refresh },
    );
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
    fetch?: ScopedFetch,
  ): Promise<ImageryTile | undefined> {
    this.asked.push(`${level}/${x}/${y}`);
    // Through the scope-bound fetch the engine gives (CS-1626), whose scope
    // holds this provider's headers; called directly, the provider's own.
    const response = fetch
      ? await fetch(this.tileUrl(x, y, level), { kind: "imagery", signal })
      : await FetchProvider.default.fetch(this.tileUrl(x, y, level), {
          kind: "imagery",
          headers: this.headers,
          signal,
        });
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
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const key = headers["X-Api-Key"] ?? new URL(url).searchParams.get("key");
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
      return { headers: { "X-Api-Key": ROTATED } };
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
    const planted = net.sent.filter((s) => s.includes(PLANTED));
    expect(planted.length).toBeGreaterThan(0);
    expect(net.sent.slice(planted.length).join("\n")).not.toContain(PLANTED);
    expect(net.sent.at(-1)).toContain(ROTATED);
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
      headers: { "X-Api-Key": ROTATED },
    }));
    // A template provider with the key as a credential's header: the
    // engine fetches.
    const template = new UrlTemplateImagery(
      "template",
      "https://tiles.test/{z}/{x}/{y}.png",
      {
        headers: new Credential({ headers: { "X-Api-Key": PLANTED } }).headers,
      },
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
      // Their resources are the page's: the worker sees only addresses.
      payloads: payloads.map(({ url }) => url),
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

  it("Bing's key goes in its metadata URL as its endpoint gave it, and never in a tile URL the engine keeps", async () => {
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
    // The host's hook now sees it in the metadata URL (CS-1626): the key is
    // part of that request's address, not a credential added after it.
    expect(hooked.join("\n")).toContain(BING_KEY);
    const kept = text({
      hooked: hooked.filter((url) => !url.includes("Imagery/Metadata")),
      tile: bing.tileUrl(5, 9, 4),
      name: bing.name,
      attributions: bing.attributions,
    });
    expect(kept).not.toContain(BING_KEY);
    expect(kept).not.toContain(ION_TOKEN);
  });
});

/** Requests that count the slots taken and given back. */
function countingRequests(): RequestScheduler & { held: number } {
  const counter = {
    held: 0,
    register: () => {},
    unregister: () => {},
    tryAcquire: () => {
      counter.held++;
      return true;
    },
    canceled: () => {},
    release: () => {
      counter.held--;
    },
  };
  return counter as unknown as RequestScheduler & { held: number };
}

/** A decoded image's stand-in, where Node has no `ImageBitmap`. */
class FakeBitmap {
  closed = false;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  close(): void {
    this.closed = true;
  }
}

/** A provider whose `fetchTile` answers with `answer`. */
function answering(
  answer: (signal: AbortSignal) => Promise<unknown>,
): ImageryProvider {
  return {
    name: "answering",
    tilingScheme: TilingScheme.webMercator,
    minimumLevel: 0,
    maximumLevel: 4,
    tileSize: 256,
    attributions: [],
    tileUrl: (x, y, level) => `https://answering.test/${level}/${x}/${y}.png`,
    fetchTile: (_x, _y, _level, signal) =>
      answer(signal) as Promise<ImageryTile | undefined>,
  };
}

interface FetchOwn {
  fetchOwn(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<{ bitmap?: unknown; bytes: number; empty?: true }>;
}

describe("what the engine takes from fetchTile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives the origin's slot back on a cancel, though the provider never settles", async () => {
    const requests = countingRequests();
    const imagery = new GlobeImagery(
      imageryOn(fakeDevice({}), fakeWorld()),
      fakeWorld(),
      answering(() => new Promise(() => {})),
      requests,
      workers([]),
    );
    const tile = terrainTile(
      { west: 0.1, east: 0.2, south: 0.3, north: 0.4 },
      8000,
    );
    imagery.update(new Map([[tile, 0]]));
    await settle();
    expect(requests.held).toBeGreaterThan(0);
    // Wanted by no tile for long enough, its sources are canceled.
    for (let i = 0; i < 40; i++) {
      imagery.update(new Map());
    }
    await settle();
    expect(requests.held).toBe(0);
    expect(imagery.stats.canceled).toBeGreaterThan(0);
  });

  it("counts an image's texels, closes one that comes after a cancel, and refuses what isn't bytes or an image", async () => {
    vi.stubGlobal("ImageBitmap", FakeBitmap);
    const run = (answer: (signal: AbortSignal) => Promise<unknown>) => {
      const imagery = new GlobeImagery(
        imageryOn(fakeDevice({}), fakeWorld()),
        fakeWorld(),
        answering(answer),
        requests,
        workers([]),
      ) as unknown as FetchOwn;
      return (signal: AbortSignal) => imagery.fetchOwn(0, 0, 1, signal);
    };
    const image = new FakeBitmap(256, 128);
    const result = await run(async () => image)(new AbortController().signal);
    expect(result.bytes).toBe(256 * 128 * 4);
    expect(result.bitmap).toBe(image);

    let deliver: (value: unknown) => void = () => {};
    const late = new FakeBitmap(256, 256);
    const controller = new AbortController();
    const canceled = run(() => new Promise((resolve) => (deliver = resolve)))(
      controller.signal,
    );
    controller.abort();
    await expect(canceled).rejects.toMatchObject({ name: "AbortError" });
    deliver(late);
    await settle();
    expect(late.closed).toBe(true);

    await expect(
      run(async () => "not a tile")(new AbortController().signal),
    ).rejects.toThrow(/answering: fetchTile gave neither bytes nor an image/);
    const empty = new FakeBitmap(0, 0);
    await expect(
      run(async () => empty)(new AbortController().signal),
    ).rejects.toThrow(/answering: fetchTile gave an empty image/);
    expect(empty.closed).toBe(true);
    // A view of bytes goes to a worker as bytes (its fake answers "empty").
    const view = await run(async () => new Uint8Array([0]))(
      new AbortController().signal,
    );
    expect(view.empty).toBe(true);
  });
});

describe("a header credential through a real worker pool", () => {
  it("is added on the page: no message to or from the worker carries it", async () => {
    const TOKEN = "planted-header-token-c7d2";
    const sent: string[] = [];
    FetchProvider.default = new FetchProvider({
      transport: async (url, init) => {
        sent.push(
          `${url} ${(init?.headers as Record<string, string>)["Authorization"]}`,
        );
        return new Response(new Uint8Array([137, 80, 78, 71]));
      },
    });
    const posted: unknown[] = [];
    const received: unknown[] = [];
    // A worker that asks the page for its job's URL, then answers the job.
    const worker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage(message: Record<string, unknown>) {
        posted.push(message);
        const reply = (data: unknown) => {
          received.push(data);
          this.onmessage?.({ data });
        };
        if (message.type === "image") {
          reply({
            fetch: 1,
            url: message.url,
            kind: "imagery",
            scope: message.id,
          });
        } else if ("fetchReply" in message) {
          const job = posted.find(
            (m) => (m as { type?: string }).type === "image",
          ) as { id: number };
          reply({ id: job.id, ok: true, result: { empty: true, bytes: 0 } });
        }
      },
      terminate: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const pool = new WorkerPool(1, () => worker as unknown as Worker);
    try {
      const credential = new Credential({
        headers: { Authorization: `Bearer ${TOKEN}` },
      });
      const imagery = new GlobeImagery(
        imageryOn(fakeDevice({}), fakeWorld()),
        fakeWorld(),
        new UrlTemplateImagery(
          "header",
          "https://header.test/{z}/{x}/{y}.png",
          {
            headers: credential.headers,
            maximumLevel: 2,
          },
        ),
        requests,
        pool,
      );
      imagery.update(
        new Map([
          [
            terrainTile({ west: 0.1, east: 0.2, south: 0.3, north: 0.4 }, 8000),
            0,
          ],
        ]),
      );
      await settle();
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.every((s) => s.endsWith(`Bearer ${TOKEN}`))).toBe(true);
      expect(
        posted.some((m) => (m as { type?: string }).type === "image"),
      ).toBe(true);
      const messages = JSON.stringify([posted, received], (_key, v: unknown) =>
        v instanceof ArrayBuffer ? "[bytes]" : v,
      );
      expect(messages).not.toContain(TOKEN);
    } finally {
      pool.destroy();
    }
  });
});
