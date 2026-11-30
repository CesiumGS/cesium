// The terrain provider seam (CS-810): terrain is a provider's tiles, not a
// tileset of its own. Quantized mesh from a `layer.json` is one provider
// (`QuantizedMeshTerrain`), with the same tile URLs and availability as
// before; any other provider, here one that fetches its own tiles with a
// renewable credential, streams through the same `TerrainSource`. A planted
// token reaches the server and nothing else. Every token here is a fake.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  QuantizedMeshTerrain,
  type TerrainProvider,
  type TerrainTile,
} from "../packages/core/src/globe/TerrainProvider.ts";
import {
  TerrainSource,
  type TerrainLoader,
} from "../packages/core/src/globe/TerrainSource.ts";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";
import {
  Credential,
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import { gridTile } from "./terrainRayFixtures.ts";
import { fakeEngine } from "./fakeGpu.ts";

const PLANTED = "planted-terrain-token-41aa";
const ROTATED = "rotated-terrain-token-0f3e";

const EMPTY_ASSET = {
  meshes: [],
  materials: [],
  textures: [],
  images: [],
  draws: [],
  featureTables: [],
  warnings: [],
} as unknown as GltfAsset;

type Request = Parameters<TerrainLoader>[0];

/** A loader that records each request and answers a flat 50 m tile. */
function recordingLoader(requests: Request[]): TerrainLoader {
  return async (request) => {
    requests.push(request);
    return {
      // Its own copy: the source writes a tile's credits on it.
      asset: { ...EMPTY_ASSET },
      info: {
        minimumHeight: 50,
        maximumHeight: 50,
        sphere: { center: [0, 0, 0], radius: 1 },
        quadrants: [
          [50, 50],
          [50, 50],
          [50, 50],
          [50, 50],
        ],
        heights: gridTile(request.rect, 9, () => 50).heights,
      },
    };
  };
}

afterEach(() => {
  FetchProvider.default = new FetchProvider();
});

describe("quantized mesh as a provider", () => {
  const layer = {
    format: "quantized-mesh-1.0",
    tiles: ["{z}/{x}/{y}.terrain?v={version}"],
    version: "1.2.0",
    extensions: ["octvertexnormals", "metadata", "watermask"],
    metadataAvailability: 10,
    attribution: "Sample terrain",
    available: [
      [{ startX: 0, startY: 0, endX: 1, endY: 0 }],
      // Level 1: only the south-west tile (TMS row 0 is the south).
      [{ startX: 0, startY: 0, endX: 0, endY: 0 }],
    ],
  };

  function serveLayer(): void {
    FetchProvider.default = new FetchProvider({
      transport: async () => Response.json(layer),
    });
  }

  it("answers availability and tile URLs with rows from the north, as TMS rows on the wire", async () => {
    serveLayer();
    const terrain = await QuantizedMeshTerrain.fromUrl(
      "https://terrain.test/layer.json",
    );
    expect(terrain.tilingScheme).toBe(TilingScheme.geographic);
    // Level 1 has two rows; the south one (TMS 0) is row 1 from the north.
    expect(terrain.available(0, 1, 1)).toBe(true);
    expect(terrain.available(0, 0, 1)).toBe(false);
    expect(terrain.tileUrl(0, 1, 1)).toBe(
      "https://terrain.test/1/0/0.terrain?v=1.2.0&extensions=octvertexnormals-metadata",
    );
    // Levels past layer.json's two are listed by level 0's metadata, then
    // level 10's, and so on.
    expect(terrain.availabilityListedAt(1)).toBeUndefined();
    expect(terrain.availabilityListedAt(2)).toBe(0);
    expect(terrain.availabilityListedAt(10)).toBe(0);
    expect(terrain.availabilityListedAt(11)).toBe(10);
    terrain.listedAvailability(2, [
      [{ startX: 1, startY: 3, endX: 1, endY: 3 }],
    ]);
    expect(terrain.available(1, 0, 2)).toBe(true);
    expect(terrain.attributions).toEqual([
      { html: "Sample terrain", collapsible: true },
    ]);
  });

  it("gives TerrainSource the tile URLs it built itself before", async () => {
    serveLayer();
    const requests: Request[] = [];
    const source = await TerrainSource.create(
      "https://terrain.test/layer.json",
      undefined,
      recordingLoader(requests),
      { warnings: new Set() },
    );
    expect(source.root.children.map((t) => t.contentUrl)).toEqual([
      "https://terrain.test/0/0/0.terrain?v=1.2.0&extensions=octvertexnormals-metadata",
      "https://terrain.test/0/1/0.terrain?v=1.2.0&extensions=octvertexnormals-metadata",
    ]);
    const west = source.root.children[0]!;
    await source.loadTile(west, new AbortController().signal);
    // Only its south-west child has data; the others fill from it.
    const urls = west.children.map((t) => t.contentUrl);
    expect(urls[0]).toBe(
      "https://terrain.test/1/0/0.terrain?v=1.2.0&extensions=octvertexnormals-metadata",
    );
    expect(urls.slice(1)).toEqual([undefined, undefined, undefined]);
  });
});

/**
 * A provider that fetches its own quantized-mesh tiles with a renewable
 * bearer token: as a STAC asset's signed request or a gateway would.
 */
class SignedTerrain implements TerrainProvider {
  readonly name = "signed terrain";
  readonly tilingScheme = TilingScheme.geographic;
  readonly format = "quantized-mesh" as const;
  readonly attributions = [];
  readonly credential = new Credential(
    { headers: { Authorization: `Bearer ${PLANTED}` } },
    {
      refresh: async () => ({
        headers: { Authorization: `Bearer ${ROTATED}` },
      }),
    },
  );
  readonly asked: string[] = [];

  get headers(): Record<string, string> {
    return this.credential.headers;
  }

  available(): boolean {
    return true;
  }

  tileUrl(x: number, y: number, level: number): string {
    return `https://signed-terrain.test/tiles/${level}/${x}/${y}.terrain`;
  }

  async fetchTile(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<TerrainTile> {
    this.asked.push(`${level}/${x}/${y}`);
    const response = await FetchProvider.default.fetch(
      this.tileUrl(x, y, level),
      { kind: "terrain", headers: this.headers, signal },
    );
    if (!response.ok) {
      throw new Error(`signed terrain ${level}/${x}/${y}: ${response.status}`);
    }
    return { format: "quantized-mesh", bytes: await response.arrayBuffer() };
  }
}

describe("any provider's terrain", () => {
  it("streams through TerrainSource: the provider fetches, the worker decodes its bytes", async () => {
    const sent: string[] = [];
    const transport: FetchTransport = async (url, init) => {
      const auth = (init?.headers as Record<string, string>)["Authorization"];
      sent.push(`${url} ${auth}`);
      return auth === `Bearer ${ROTATED}`
        ? new Response(new Uint8Array([1, 2, 3, 4]))
        : new Response(null, { status: 401 });
    };
    const hooked: string[] = [];
    FetchProvider.default = new FetchProvider({
      transport,
      onRequest: (request) => {
        hooked.push(`${request.url} ${JSON.stringify(request.headers)}`);
      },
    });
    const provider = new SignedTerrain();
    const requests: Request[] = [];
    const source = TerrainSource.fromProvider(
      provider,
      recordingLoader(requests),
      { warnings: new Set() },
    );
    const east: Tile = source.root.children[1]!;
    await source.loadTile(east, new AbortController().signal);
    // The level-0 east tile: row 0 from the north in the provider's terms.
    expect(provider.asked).toEqual(["0/1/0"]);
    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect([...new Uint8Array(request.body!)]).toEqual([1, 2, 3, 4]);
    expect(request.url).toBe(provider.tileUrl(1, 0, 0));
    // The provider fetched it: the job holds no resource to send.
    expect(request.resource).toBeUndefined();
    // Refused with the planted token, renewed once, sent again.
    expect(sent).toEqual([
      `${provider.tileUrl(1, 0, 0)} Bearer ${PLANTED}`,
      `${provider.tileUrl(1, 0, 0)} Bearer ${ROTATED}`,
    ]);
    // Its children's URLs are the provider's, with rows from the north.
    const children = east.children.map((t) => t.contentUrl);
    expect(children).toContain(
      "https://signed-terrain.test/tiles/1/2/1.terrain",
    );
    // The token reached the server, and nothing the engine keeps or shows.
    const kept = JSON.stringify({
      request: { ...request, headers: undefined, body: undefined },
      urls: [...children, source.url, east.contentUrl],
      hooked,
    });
    for (const token of [PLANTED, ROTATED]) {
      expect(kept).not.toContain(token);
    }
  });

  it("refuses a provider it can't draw yet, saying why", () => {
    const load = recordingLoader([]);
    const tree = { warnings: new Set<string>() };
    const heightmap: TerrainProvider = {
      name: "coverage",
      tilingScheme: TilingScheme.geographic,
      format: "heightmap",
      available: () => true,
      tileUrl: () => "https://coverage.test/tile",
      attributions: [],
    };
    expect(() => TerrainSource.fromProvider(heightmap, load, tree)).toThrow(
      /coverage: heightmap tiles are not drawn yet/,
    );
    const mercator: TerrainProvider = {
      ...heightmap,
      name: "mercator",
      format: "quantized-mesh",
      tilingScheme: TilingScheme.webMercator,
    };
    expect(() => TerrainSource.fromProvider(mercator, load, tree)).toThrow(
      /WebMercatorQuad is not the geographic quadtree/,
    );
  });
});

/** A provider whose `fetchTile` answers with `answer`, crediting each tile. */
function answering(
  answer: (signal: AbortSignal) => Promise<unknown>,
): TerrainProvider {
  return {
    name: "answering",
    tilingScheme: TilingScheme.geographic,
    format: "quantized-mesh",
    headers: { "X-Gateway": "terrain" },
    attributions: [{ html: "Answering terrain", collapsible: false }],
    available: () => true,
    tileUrl: (x, y, level) => `https://answering.test/${level}/${x}/${y}`,
    tileCredits: (x, y, level) => [`Survey ${level}/${x}/${y}`],
    fetchTile: (_x, _y, _level, signal) =>
      answer(signal) as Promise<TerrainTile>,
  };
}

describe("what the terrain source takes from fetchTile", () => {
  const tree = () => ({ warnings: new Set<string>() });

  it("stops waiting on a cancel, though the provider never settles", async () => {
    const source = TerrainSource.fromProvider(
      answering(() => new Promise(() => {})),
      recordingLoader([]),
      tree(),
    );
    const controller = new AbortController();
    const loading = source.loadTile(
      source.root.children[0]!,
      controller.signal,
    );
    controller.abort();
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  }, 2000);

  it("takes a view of bytes, refuses anything else, sends the job no headers, and credits the tile", async () => {
    const requests: Request[] = [];
    const run = async (answer: () => Promise<unknown>) => {
      const source = TerrainSource.fromProvider(
        answering(answer),
        recordingLoader(requests),
        tree(),
      );
      return source.loadTile(
        source.root.children[1]!,
        new AbortController().signal,
      );
    };
    const asset = await run(async () => ({
      format: "quantized-mesh",
      bytes: new Uint8Array([9, 8, 7, 6, 5]).subarray(1, 4),
    }));
    const request = requests.at(-1)!;
    expect([...new Uint8Array(request.body!)]).toEqual([8, 7, 6]);
    // The worker fetches nothing for it, so it holds no resource.
    expect(request.resource).toBeUndefined();
    // East tile, level 0, row 0 from the north.
    expect(asset.copyright).toBe("Survey 0/1/0");
    await expect(
      run(async () => ({ format: "quantized-mesh", bytes: "not bytes" })),
    ).rejects.toThrow(/answering: fetchTile gave no bytes/);
    await expect(run(async () => undefined)).rejects.toThrow(
      /answering: fetchTile gave no tile/,
    );
    await expect(
      run(async () => ({
        format: "heightmap",
        width: 2,
        height: 2,
        heights: new Float32Array(4),
      })),
    ).rejects.toThrow(/answering: fetchTile gave a heightmap tile/);
  });
});

describe("terrain credits on the globe", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("a provider's attributions join the globe's, after the caller's, on both of addTerrain's paths", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld();
    const caller = { html: "Caller's credit", collapsible: false };
    const globe = await engine.addTerrain(
      world,
      answering(async () => ({
        format: "quantized-mesh",
        bytes: new ArrayBuffer(4),
      })),
      { attributions: [caller] },
    );
    expect(globe.attributions).toEqual([
      caller,
      { html: "Answering terrain", collapsible: false },
    ]);
    vi.stubGlobal("fetch", async () =>
      Response.json({
        format: "quantized-mesh-1.0",
        tiles: ["{z}/{x}/{y}.terrain"],
        attribution: "Layer credit",
      }),
    );
    const layered = await engine.addTerrain(
      world,
      "https://terrain.test/layer.json",
    );
    expect(layered.attributions).toEqual([
      { html: "Layer credit", collapsible: true },
    ]);
  });
});
