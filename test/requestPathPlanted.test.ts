// A planted canary per fetch path (CS-1626, `docs/design/request-path.md`,
// "The implementation item"): a key in the root's query and a header value,
// each a fake. Each test checks that the key reaches only the hosts the
// owner's rule allows (the root's origin, and a template's own hosts), that
// the header goes only where CS-966 binds it, that no loader-held URL and no
// worker message holds either, and that what the engine shows elides it.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
// The decoders' wasm modules don't load in Node, and nothing here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import { collectFullDetailContents } from "../packages/core/src/tiles/fullDetail.ts";
import { addTerrain } from "../packages/core/src/scene/engineContent.ts";
import { CityLight } from "../packages/core/src/globe/cityLight.ts";
import { GlobeImagery } from "../packages/core/src/globe/GlobeImagery.ts";
import { HttpDataProvider } from "../packages/core/src/io/dataResources.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import { ShaderBindings } from "../packages/core/src/scene/ShaderBindings.ts";
import {
  UrlTemplateImagery,
  ImageryRequests,
  type ImageryProvider,
} from "../packages/core/src/globe/ImageryProvider.ts";
import { BingImagery, IonTmsImagery } from "../packages/ion/src/ionImagery.ts";
import { TerrainSource } from "../packages/core/src/globe/TerrainSource.ts";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";
import {
  bindToHosts,
  Credential,
  DefaultProxy,
  FetchProvider,
  type FetchTransport,
  type RequestKind,
} from "../packages/core/src/io/fetchProvider.ts";
import { parseGltf } from "../packages/core/src/io/gltfParse.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import { ionDefaults, resolveIonAsset } from "../packages/ion/src/ion.ts";
import {
  readDecoderWasm,
  useBundledFetch,
} from "../packages/core/src/io/decoderWasm.ts";
import {
  childResource,
  composeUrl,
  engineFetch,
  fetchResource,
  RequestScope,
  requestScope,
  rootResource,
  type ResourceRef,
} from "../packages/core/src/io/requestPath.ts";
import {
  settleWorkerFetch,
  WorkerFetchServer,
  workerFetch,
  type WorkerFetchReply,
} from "../packages/core/src/io/workerFetch.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { SelectionView } from "../packages/core/src/streaming/Stepwise.ts";
import { Tileset3D } from "../packages/core/src/streaming/Tileset3D.ts";
import { tileContentIdentity } from "../packages/core/src/streaming/tilesetUpload.ts";
import { fakeEngine } from "./fakeGpu.ts";

const KEY = "canary-key-8e11";
const HEADER = "canary-header-c702";
const CANARIES = [KEY, HEADER];
const R = 6_378_137;

interface Sent {
  url: string;
  kind: RequestKind;
  headers: Record<string, string>;
}

/** The engine's provider, recording each request (with its kind) and serving `files` by URL without its query. */
function serve(
  files: Record<string, (url: string) => Response>,
  options: { proxy?: DefaultProxy } = {},
): Sent[] {
  const sent: Sent[] = [];
  let kind: RequestKind = "other";
  const transport: FetchTransport = async (url, init) => {
    sent.push({
      url,
      kind,
      headers: { ...(init?.headers as Record<string, string> | undefined) },
    });
    const file = files[url.split("?")[0]!];
    return file ? file(url) : new Response("not found", { status: 404 });
  };
  FetchProvider.default = new FetchProvider({
    transport,
    ...(options.proxy ? { proxy: options.proxy } : {}),
    onRequest: (request) => {
      kind = request.kind;
    },
  });
  return sent;
}

const json = (value: unknown) => () =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

/** The requests sent to `origin`. */
const to = (sent: Sent[], origin: string) =>
  sent.filter((s) => new URL(s.url).origin === origin);

/** Whether `s` carries the key in its query, and the header. */
const carries = (s: Sent) => ({
  key: new URL(s.url).searchParams.get("key") === KEY,
  header: s.headers["X-Canary"] === HEADER,
});

/** Text of anything, for a canary search. */
const text = (value: unknown) =>
  JSON.stringify(value, (_k, v: unknown) =>
    v instanceof Error ? `${v.name}: ${v.message}\n${v.stack}` : v,
  );

const leaks = (value: unknown) =>
  CANARIES.filter((c) => text(value).includes(c));

let saved: FetchProvider;
beforeAll(() => {
  saved = FetchProvider.default;
});
afterEach(() => {
  FetchProvider.default = saved;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("3D Tiles: the root, an external tileset and a tile's content", () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = await fakeEngine();
  });

  const box = [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10];
  const at = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 0, 1];
  const tile = (uri: string) => ({
    geometricError: 0,
    boundingVolume: { box },
    content: { uri },
  });

  /** One triangle, one draw. */
  const triangle = (): GltfAsset => ({
    meshes: [
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
      },
    ],
    materials: [],
    textures: [],
    images: [],
    draws: [{ mesh: 0, material: -1, matrix: m4.mat4() }],
    featureTables: [],
    warnings: [],
  });

  const view = (): SelectionView => ({
    id: 0,
    position: new Float64Array([R + 1000, 0, 0]),
    direction: new Float64Array([-1, 0, 0]),
    cartographic: { longitude: 0, latitude: 0, height: 1000 },
    planes: new Float64Array(0),
    sseDenominator: 2 * Math.tan(Math.PI / 6),
    height: 1000,
  });

  it("the key reaches the root's origin only, and nothing the engine keeps, posts or shows holds a canary", async () => {
    const sent = serve({
      "https://tiles.test/t/tileset.json": json({
        asset: { version: "1.1" },
        geometricError: 1e6,
        root: {
          geometricError: 1e6,
          refine: "REPLACE",
          transform: at,
          boundingVolume: { box },
          children: [
            tile("c.b3dm"),
            tile("https://other.test/o.b3dm"),
            tile("sub/ext.json"),
            tile("fails.b3dm"),
          ],
        },
      }),
      "https://tiles.test/t/sub/ext.json": json({
        asset: { version: "1.1" },
        geometricError: 0,
        root: tile("e.b3dm"),
      }),
      "https://tiles.test/t/c.b3dm": () => new Response("glb"),
      "https://tiles.test/t/sub/e.b3dm": () => new Response("glb"),
      "https://other.test/o.b3dm": () => new Response("glb"),
    });
    const posted: unknown[] = [];
    const request = vi
      .spyOn(engine.scene.workers, "request")
      .mockImplementation(async (_type, payload) => {
        // What the worker gets: everything but the resource, which the
        // pool keeps on the page.
        const { resource, ...message } = payload as { resource: ResourceRef };
        posted.push(message);
        const response = await fetchResource(resource, { kind: "content" });
        if (!response.ok) {
          throw new Error(`content request failed (${response.status})`);
        }
        return triangle() as never;
      });
    const shown: string[] = [];
    const tileset = await Tileset3D.load(
      engine,
      engine.createWorld(),
      `https://tiles.test/t/tileset.json?key=${KEY}&v=4`,
      { headers: { "X-Canary": HEADER } },
    );
    tileset.events.on("request", ({ url }) => shown.push(url));
    try {
      for (let i = 0; i < 200 && sent.length < 6; i++) {
        tileset.update([view()]);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      tileset.destroy();
      request.mockRestore();
    }
    const urls = sent.map((s) => s.url.split("?")[0]);
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://tiles.test/t/tileset.json",
        "https://tiles.test/t/c.b3dm",
        "https://tiles.test/t/sub/ext.json",
        "https://tiles.test/t/sub/e.b3dm",
        "https://other.test/o.b3dm",
        "https://tiles.test/t/fails.b3dm",
      ]),
    );
    for (const s of to(sent, "https://tiles.test")) {
      expect(carries(s), s.url).toEqual({ key: true, header: true });
    }
    for (const s of to(sent, "https://other.test")) {
      expect(leaks(s), s.url).toEqual([]);
    }
    // Loader-held URLs: the root's own address, tiles' own addresses.
    expect(tileset.url).toBe("https://tiles.test/t/tileset.json");
    expect(leaks(tileset.root.children.map((t) => t.contentUrl))).toEqual([]);
    // Worker messages, the "request" event and the failure's warning.
    expect(posted.length).toBeGreaterThan(0);
    expect(leaks(posted)).toEqual([]);
    expect(shown.length).toBeGreaterThan(0);
    expect(leaks(shown)).toEqual([]);
    expect(shown).toContain("https://tiles.test/t/c.b3dm");
    expect(leaks([...tileset.warnings])).toEqual([]);
  });

  it("headers beside a requestScope are refused, not dropped; a scope given is released when its tileset fails to load or is destroyed", async () => {
    const given = new RequestScope({
      root: `https://tiles.test/t/tileset.json?key=${KEY}`,
    });
    await expect(
      Tileset3D.load(engine, engine.createWorld(), given.root!.href, {
        requestScope: given,
        headers: { "X-Canary": HEADER },
      }),
    ).rejects.toThrow(/headers can't be combined with a requestScope/);
    // A refused JSON: the scope is released.
    serve({
      "https://tiles.test/t/tileset.json": () =>
        new Response("{}", { status: 404 }),
    });
    await expect(
      Tileset3D.load(engine, engine.createWorld(), given.root!.href, {
        requestScope: given,
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(given.signal.aborted).toBe(true);
    // A JSON that doesn't build a tree: released too.
    const broken = new RequestScope({
      root: "https://tiles.test/t/tileset.json",
    });
    serve({
      "https://tiles.test/t/tileset.json": json({ asset: { version: "1.1" } }),
    });
    await expect(
      Tileset3D.load(engine, engine.createWorld(), broken.root!.href, {
        requestScope: broken,
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(broken.signal.aborted).toBe(true);
    // A loaded tileset releases its scope with it.
    const ok = new RequestScope({ root: "https://tiles.test/t/tileset.json" });
    serve({
      "https://tiles.test/t/tileset.json": json({
        asset: { version: "1.1" },
        geometricError: 1,
        root: { geometricError: 1, boundingVolume: { box }, refine: "ADD" },
      }),
    });
    const tileset = await Tileset3D.load(
      engine,
      engine.createWorld(),
      ok.root!.href,
      {
        requestScope: ok,
      },
    );
    expect(ok.signal.aborted).toBe(false);
    tileset.destroy();
    expect(ok.signal.aborted).toBe(true);
  });

  it("addTerrain refuses headers beside a requestScope, and releases a scope whose layer.json fails", async () => {
    const given = new RequestScope({ root: "https://terrain.test/w/" });
    const world = engine.createWorld();
    await expect(
      addTerrain(engine, world, "https://terrain.test/w/", {
        requestScope: given,
        headers: { "X-Canary": HEADER },
      }),
    ).rejects.toThrow(/headers can't be combined with a requestScope/);
    expect(given.signal.aborted).toBe(false);
    serve({});
    await expect(
      addTerrain(engine, world, "https://terrain.test/w/", {
        requestScope: given,
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(given.signal.aborted).toBe(true);
  });

  it("a tile's identity is its own address: the root's keys and a new root change nothing; the source drops the query (a version goes in a declared name, CS-269)", async () => {
    const scope = new RequestScope({
      root: `https://assets.ion.cesium.com/1/tileset.json?v=3&key=${KEY}`,
    });
    const root = rootResource(scope);
    const tileset = { sourceIdentity: "" };
    const { canonicalSource } =
      await import("../packages/core/src/scene/identity.ts");
    tileset.sourceIdentity = canonicalSource(scope.root!.href);
    const tileOf = (base: ResourceRef) =>
      ({
        contentUrl: new URL("c/1.b3dm", base.address).href,
        globe: undefined,
      }) as never;
    const before = tileContentIdentity(tileset, tileOf(root));
    expect(before).toEqual({
      source: "https://assets.ion.cesium.com/1/tileset.json",
      content: "c/1.b3dm",
    });
    // A new root's query: identity unchanged.
    const answered = new RequestScope({
      root: `https://assets.ion.cesium.com/1/tileset.json?v=3&key=${KEY}-2`,
    });
    expect(
      tileContentIdentity(tileset, tileOf(rootResource(answered))),
    ).toEqual(before);
  });

  it("the full-detail walk sends the key to the root's origin, and gives the host each content as the path would send it", async () => {
    const sent = serve({
      "https://tiles.test/t/tileset.json": json({
        asset: { version: "1.1" },
        root: {
          refine: "ADD",
          content: { uri: "c.b3dm" },
          children: [
            { content: { uri: "sub/ext.json" } },
            { content: { uri: "https://other.test/x.json" } },
          ],
        },
      }),
      "https://tiles.test/t/sub/ext.json": json({
        asset: { version: "1.1" },
        root: { content: { uri: "e.b3dm" } },
      }),
      "https://other.test/x.json": json({
        asset: { version: "1.1" },
        root: { content: { uri: "o.b3dm" } },
      }),
    });
    const out: { url: string }[] = [];
    await collectFullDetailContents(
      `https://tiles.test/t/tileset.json?key=${KEY}`,
      { "X-Canary": HEADER },
      m4.mat4(),
      out as never,
      new Set(),
    );
    for (const s of to(sent, "https://tiles.test")) {
      expect(carries(s)).toEqual({ key: true, header: true });
    }
    expect(leaks(to(sent, "https://other.test"))).toEqual([]);
    expect(out.map((c) => c.url)).toEqual([
      `https://tiles.test/t/c.b3dm?key=${KEY}`,
      `https://tiles.test/t/sub/e.b3dm?key=${KEY}`,
      "https://other.test/o.b3dm",
    ]);
  });
});

describe("glTF in a worker: a buffer, and an i3dm's external glTF's buffer", () => {
  /** A one-triangle glTF whose positions are in `positions`. */
  const gltf = (positions: string) => ({
    asset: { version: "2.0" },
    buffers: [
      { uri: positions, byteLength: 36 },
      { uri: "indices.bin", byteLength: 6 },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 1, byteOffset: 0, byteLength: 6 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  });
  const positions = () =>
    new Response(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const indices = () => new Response(new Uint16Array([0, 1, 2]).buffer);

  /** An i3dm of one instance whose glTF is at `uri`. */
  function i3dmByUri(uri: string): Uint8Array {
    const head = new TextEncoder().encode(
      JSON.stringify({ INSTANCES_LENGTH: 1, POSITION: { byteOffset: 0 } }),
    );
    const bin = new Uint8Array(12);
    const body = new TextEncoder().encode(uri);
    const out = new Uint8Array(32 + head.length + bin.length + body.length);
    out.set(new TextEncoder().encode("i3dm"));
    const v = new DataView(out.buffer);
    v.setUint32(4, 1, true);
    v.setUint32(8, out.length, true);
    v.setUint32(12, head.length, true);
    v.setUint32(16, bin.length, true);
    out.set(head, 32);
    out.set(body, 32 + head.length + bin.length);
    return out;
  }

  /** Parses `url` as a content job: the worker's requests served on the page under `resource`. */
  async function parseInWorker(resource: ResourceRef): Promise<unknown[]> {
    const toPage: unknown[] = [];
    const server = new WorkerFetchServer({
      postMessage: (reply: WorkerFetchReply) => settleWorkerFetch(reply),
    });
    vi.stubGlobal("postMessage", (message: unknown) => {
      toPage.push(structuredClone(message));
      server.serve(message as never);
    });
    server.open(21, resource);
    await parseGltf(resource.address, "rgba8", (url, signal, parent) =>
      workerFetch(url, {
        kind: "content",
        scope: 21,
        ...(parent !== undefined ? { parent } : {}),
        ...(signal ? { signal } : {}),
      }),
    );
    server.close(21);
    return toPage;
  }

  it("a glTF's buffers inherit the root's key on its origin, never another's, and the worker never holds it", async () => {
    const sent = serve({
      "https://tiles.test/t/m/a.gltf": json(gltf("https://other.test/p.bin")),
      "https://other.test/p.bin": positions,
      "https://tiles.test/t/m/indices.bin": indices,
    });
    const scope = new RequestScope({
      root: `https://tiles.test/t/tileset.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const content: ResourceRef = {
      scope,
      address: "https://tiles.test/t/m/a.gltf",
      parent: rootResource(scope),
    };
    const toPage = await parseInWorker(content);
    for (const s of to(sent, "https://tiles.test")) {
      expect(carries(s), s.url).toEqual({ key: true, header: true });
    }
    expect(leaks(to(sent, "https://other.test"))).toEqual([]);
    expect(toPage.length).toBe(3);
    expect(leaks(toPage)).toEqual([]);
  });

  it("an i3dm's external glTF names its buffers as their parent, which the page checks it served", async () => {
    const sent = serve({
      "https://tiles.test/t/i.i3dm": () =>
        new Response(i3dmByUri("g/model.gltf?session=S").slice().buffer),
      "https://tiles.test/t/g/model.gltf": json(gltf("p.bin")),
      "https://tiles.test/t/g/p.bin": positions,
      "https://tiles.test/t/g/indices.bin": indices,
    });
    const scope = new RequestScope({
      root: `https://tiles.test/t/tileset.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const toPage = await parseInWorker({
      scope,
      address: "https://tiles.test/t/i.i3dm",
      parent: rootResource(scope),
    });
    const buffer = sent.find((s) =>
      s.url.startsWith("https://tiles.test/t/g/p.bin"),
    )!;
    // Its parent is the external glTF: it inherits that glTF's own session
    // as well as the root's key.
    expect(new URL(buffer.url).searchParams.get("session")).toBe("S");
    expect(carries(buffer)).toEqual({ key: true, header: true });
    const named = toPage.filter(
      (m) => (m as { parent?: string }).parent !== undefined,
    );
    expect(named.length).toBe(2);
    expect(leaks(toPage)).toEqual([]);
  });

  it("a parent the page didn't serve in the job is ignored: the job's resource is the parent", async () => {
    const sent = serve({ "https://tiles.test/t/x.bin": positions });
    const scope = new RequestScope({
      root: `https://tiles.test/t/tileset.json?key=${KEY}`,
    });
    const job: ResourceRef = {
      scope,
      address: "https://tiles.test/t/c.glb",
      parent: rootResource(scope),
    };
    const server = new WorkerFetchServer({ postMessage: () => {} });
    server.open(5, job);
    server.serve({
      fetch: 1,
      url: "https://tiles.test/t/x.bin",
      kind: "content",
      scope: 5,
      parent: "https://tiles.test/t/claimed.gltf?session=forged",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toBe(`https://tiles.test/t/x.bin?key=${KEY}`);
    server.close(5);
  });
});

describe("terrain: layer.json, and a tile on a second tiles host", () => {
  it("tiles inherit the root's key on layer.json's origin and on the tiles list's hosts; headers stay on the root's origin", async () => {
    const sent = serve({
      "https://terrain.test/w/layer.json": json({
        format: "quantized-mesh-1.0",
        tiles: [
          "{z}/{x}/{y}.terrain?v={version}",
          "https://t2.terrain.test/w/{z}/{x}/{y}.terrain?v={version}",
        ],
        version: "1.2",
        available: [[{ startX: 0, startY: 0, endX: 1, endY: 0 }]],
      }),
      "https://terrain.test/w/0/0/0.terrain": () => new Response("qm"),
      "https://t2.terrain.test/w/0/1/0.terrain": () => new Response("qm"),
    });
    const scope = new RequestScope({
      root: `https://terrain.test/w/?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const payloads: Record<string, unknown>[] = [];
    const source = await TerrainSource.create(
      "https://terrain.test/w/layer.json",
      undefined,
      async () => {
        throw new Error("the jobs path is used");
      },
      { warnings: new Set() },
      scope,
    );
    source.jobs = {
      submit: (spec: { payload: Record<string, unknown> }) => {
        const { resource, ...message } = spec.payload as {
          resource: ResourceRef;
        };
        payloads.push(message);
        return {
          promise: fetchResource(resource, { kind: "terrain" }).then(() => {
            throw new Error("decoded elsewhere");
          }),
          cancel: () => {},
        };
      },
    } as never;
    for (const tile of source.root.children) {
      await source.loadTile(tile, new AbortController().signal).catch(() => {});
    }
    const layer = sent.find((s) => s.url.includes("layer.json"))!;
    expect(carries(layer)).toEqual({ key: true, header: true });
    const own = sent.find((s) =>
      s.url.startsWith("https://terrain.test/w/0/"),
    )!;
    expect(carries(own)).toEqual({ key: true, header: true });
    const second = sent.find((s) =>
      s.url.startsWith("https://t2.terrain.test/"),
    )!;
    // The tiles list names its host: it inherits the key there. The headers
    // are the root's origin's alone (CS-966).
    expect(carries(second)).toEqual({ key: true, header: false });
    expect(source.url).toBe("https://terrain.test/w/layer.json");
    expect(leaks(payloads)).toEqual([]);
    expect(leaks(source.root.children.map((t) => t.contentUrl))).toEqual([]);
  });
});

describe("imagery", () => {
  it("a {s} template under a root inherits its key on its own hosts and on no other", async () => {
    const sent = serve({
      "https://a.img.test/1/0/0.png": () => new Response("png"),
      "https://b.img.test/1/1/0.png": () => new Response("png"),
    });
    const scope = new RequestScope({
      root: `https://meta.test/service.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const provider = new UrlTemplateImagery(
      "t",
      "https://{s}.img.test/{z}/{x}/{y}.png",
      { subdomains: ["a", "b"], parent: rootResource(scope) },
    );
    for (const [x, y] of [
      [0, 0],
      [1, 0],
    ] as const) {
      await fetchResource(provider.tileResource(x, y, 1), { kind: "imagery" });
    }
    expect(sent).toHaveLength(2);
    for (const s of sent) {
      // The key on the template's own hosts; the root's headers on its
      // origin only.
      expect(carries(s)).toEqual({ key: true, header: false });
    }
    expect(
      leaks([provider.tileUrl(0, 0, 1), provider.tileUrl(1, 0, 1)]),
    ).toEqual([]);
  });

  it("a template without {s} on another host inherits nothing, and its parent's key stays off it", async () => {
    const sent = serve({});
    const scope = new RequestScope({
      root: `https://meta.test/service.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const parent = rootResource(scope);
    const other = new UrlTemplateImagery(
      "o",
      "https://other.test/{z}/{x}/{y}.png",
      {
        parent,
      },
    );
    const same = new UrlTemplateImagery(
      "s",
      "https://meta.test/{z}/{x}/{y}.png",
      {
        parent,
      },
    );
    await fetchResource(other.tileResource(0, 0, 1), { kind: "imagery" });
    await fetchResource(same.tileResource(0, 0, 1), { kind: "imagery" });
    expect(leaks(sent[0])).toEqual([]);
    // The parent's own origin still inherits.
    expect(carries(sent[1]!)).toEqual({ key: true, header: true });
  });

  it("an {s} outside a template's host names no host: on another host it inherits nothing", async () => {
    const sent = serve({});
    const scope = new RequestScope({
      root: `https://meta.test/service.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const parent = rootResource(scope);
    const inPath = new UrlTemplateImagery(
      "p",
      "https://other.test/{s}/{z}/{x}/{y}.png",
      { subdomains: ["a", "b"], parent },
    );
    const inHost = new UrlTemplateImagery(
      "h",
      "https://{s}.other.test/{z}/{x}/{y}.png",
      { subdomains: ["a", "b"], parent },
    );
    await fetchResource(inPath.tileResource(0, 0, 1), { kind: "imagery" });
    await fetchResource(inHost.tileResource(0, 0, 1), { kind: "imagery" });
    expect(leaks(sent[0])).toEqual([]);
    // An `{s}` in the host names its hosts: they inherit the query.
    expect(new URL(sent[1]!.url).searchParams.get("key")).toBe(KEY);
  });

  it("a template can't take headers of its own beside a parent: the parent's scope holds the credentials", () => {
    const scope = new RequestScope({ root: "https://meta.test/service.json" });
    expect(
      () =>
        new UrlTemplateImagery("t", "https://meta.test/{z}/{x}/{y}.png", {
          parent: rootResource(scope),
          headers: { "X-Canary": HEADER },
        }),
    ).toThrow(/can't be combined with a parent/);
  });

  it("headers bound to no host go nowhere", async () => {
    const sent = serve({});
    const none = bindToHosts({ "X-Canary": HEADER }, []);
    await FetchProvider.default.fetch("https://anywhere.test/x", {
      headers: none,
    });
    expect(leaks(sent)).toEqual([]);
  });

  it("a template's own headers go only to its own hosts", async () => {
    const sent = serve({});
    const provider = new UrlTemplateImagery(
      "t",
      "https://{s}.img.test/{z}/{x}/{y}.png",
      {
        subdomains: ["a", "b"],
        headers: { "X-Canary": HEADER },
      },
    );
    await fetchResource(provider.tileResource(0, 0, 1));
    await FetchProvider.default.fetch("https://elsewhere.test/x.png", {
      headers: provider.headers,
    });
    expect(sent[0]!.headers["X-Canary"]).toBe(HEADER);
    expect(sent[1]!.headers["X-Canary"]).toBeUndefined();
  });

  it("a fetchTile provider's requests through its ScopedFetch carry its headers", async () => {
    const sent = serve({ "https://own.test/1/0/0": () => new Response("png") });
    const provider = {
      name: "own",
      tilingScheme: TilingScheme.webMercator,
      minimumLevel: 0,
      maximumLevel: 3,
      tileSize: 256,
      attributions: [],
      headers: { "X-Canary": HEADER },
      tileUrl: (x: number, y: number, level: number) =>
        `https://own.test/${level}/${x}/${y}`,
    } satisfies ImageryProvider;
    const requests = new ImageryRequests(provider);
    const response = await requests.fetch(provider.tileUrl(0, 0, 1), {
      kind: "imagery",
    });
    expect(response.ok).toBe(true);
    expect(sent[0]!.headers["X-Canary"]).toBe(HEADER);
    expect(sent[0]!.kind).toBe("imagery");
  });

  it("ion's TMS: tilemapresource.xml and its tiles inherit the root's key, on its origin", async () => {
    ionDefaults.accessToken = "fake-ion-token";
    vi.stubGlobal(
      "DOMParser",
      class {
        parseFromString() {
          return {
            querySelector: (s: string) =>
              s === "SRS"
                ? { textContent: "EPSG:3857" }
                : {
                    getAttribute: (a: string) =>
                      a === "extension" ? "png" : "256",
                  },
            querySelectorAll: () => [{ getAttribute: () => "3" }],
          };
        }
      },
    );
    const sent = serve({
      "https://api.ion.test/v1/assets/3812/endpoint": json({
        type: "IMAGERY",
        url: `https://assets.ion.test/3812/?key=${KEY}`,
        accessToken: HEADER,
      }),
      "https://assets.ion.test/3812/tilemapresource.xml": () =>
        new Response("<x/>"),
      "https://assets.ion.test/3812/1/0/1.png": () => new Response("png"),
    });
    const imagery = await IonTmsImagery.fromIon(3812, {
      server: "https://api.ion.test/",
    });
    await fetchResource(imagery.tileResource(0, 0, 1), { kind: "imagery" });
    const map = sent.find((s) => s.url.includes("tilemapresource"))!;
    expect(new URL(map.url).searchParams.get("key")).toBe(KEY);
    const tile = sent.at(-1)!;
    expect(tile.url).toBe(`https://assets.ion.test/3812/1/0/1.png?key=${KEY}`);
    expect(tile.headers.Authorization).toBe(`Bearer ${HEADER}`);
    expect(leaks(imagery.tileUrl(0, 0, 1))).toEqual([]);
  });

  it("Bing's metadata carries its key in its URL, and a bare proxy strips it; its tiles carry none", async () => {
    ionDefaults.accessToken = "fake-ion-token";
    const sent = serve(
      {
        "https://api.ion.test/v1/assets/2/endpoint": json({
          type: "IMAGERY",
          externalType: "BING",
          options: { url: "https://dev.virtualearth.test/", key: KEY },
        }),
        // The bare proxy forwards both the endpoint and the metadata.
        "https://proxy.test/p/": (url) =>
          decodeURIComponent(url).includes("/endpoint")
            ? json({
                type: "IMAGERY",
                externalType: "BING",
                options: { url: "https://dev.virtualearth.test/", key: KEY },
              })()
            : json({
                resourceSets: [
                  {
                    resources: [
                      {
                        imageUrl:
                          "https://ecn.{subdomain}.tiles.virtualearth.test/tiles/a{quadkey}.jpeg?g=1",
                        imageUrlSubdomains: ["t0"],
                      },
                    ],
                  },
                ],
              })(),
      },
      { proxy: new DefaultProxy("https://proxy.test/p/") },
    );
    const bing = await BingImagery.fromIon(2, {
      server: "https://api.ion.test/",
    });
    const metadata = sent.find((s) =>
      decodeURIComponent(s.url).includes("Imagery/Metadata"),
    )!;
    expect(decodeURIComponent(metadata.url)).not.toContain(KEY);
    expect(leaks(bing.tileUrl(5, 9, 4))).toEqual([]);
  });

  it("Bing's metadata request sends its key as given without a proxy", async () => {
    ionDefaults.accessToken = "fake-ion-token";
    const sent = serve({
      "https://api.ion.test/v1/assets/2/endpoint": json({
        type: "IMAGERY",
        externalType: "BING",
        options: { url: "https://dev.virtualearth.test/", key: KEY },
      }),
      "https://dev.virtualearth.test/REST/v1/Imagery/Metadata/Aerial": json({
        resourceSets: [
          { resources: [{ imageUrl: "https://ecn.t.test/a{quadkey}.jpeg" }] },
        ],
      }),
    });
    await BingImagery.fromIon(2, { server: "https://api.ion.test/" });
    const metadata = sent.find((s) => s.url.includes("Imagery/Metadata"))!;
    expect(new URL(metadata.url).searchParams.get("key")).toBe(KEY);
    expect(metadata.kind).toBe("endpoint");
  });
});

describe("the night lights", () => {
  /** An image stand-in, where Node has none. */
  const stubImages = () =>
    vi.stubGlobal("createImageBitmap", async () => {
      throw new Error("no image");
    });

  it("a lights provider under a root sends its key and header to its origin", async () => {
    stubImages();
    const sent = serve({});
    const scope = new RequestScope({
      root: `https://lights.test/service.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    const provider = new UrlTemplateImagery(
      "lights",
      "https://lights.test/{z}/{x}/{y}.png",
      { parent: rootResource(scope) },
    );
    new CityLight(provider, () => {}).around(0, 0);
    await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(4));
    for (const s of sent) {
      expect(carries(s)).toEqual({ key: true, header: true });
    }
  });

  it("a provider that keeps no scope gets one of its own, released with the layer that made it", async () => {
    stubImages();
    const sent = serve({});
    const provider = {
      name: "own",
      tilingScheme: TilingScheme.webMercator,
      minimumLevel: 0,
      maximumLevel: 3,
      tileSize: 256,
      attributions: [],
      headers: { "X-Canary": HEADER },
      tileUrl: (x: number, y: number, level: number) =>
        `https://own.test/${level}/${x}/${y}.png`,
    } satisfies ImageryProvider;
    const requests = new ImageryRequests(provider);
    new CityLight(provider, () => {}, requests).around(0, 0);
    await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(4));
    for (const s of sent) {
      expect(s.headers["X-Canary"]).toBe(HEADER);
    }
    expect(requests.scope.signal.aborted).toBe(false);
    requests.release();
    expect(requests.scope.signal.aborted).toBe(true);
  });

  it("ion's TMS keeps its scope while a layer uses it, releases it with the last, and makes one again for the next", async () => {
    ionDefaults.accessToken = "fake-ion-token";
    vi.stubGlobal(
      "DOMParser",
      class {
        parseFromString() {
          return {
            querySelector: (q: string) =>
              q === "SRS"
                ? { textContent: "EPSG:3857" }
                : {
                    getAttribute: (a: string) =>
                      a === "extension" ? "png" : "256",
                  },
            querySelectorAll: () => [{ getAttribute: () => "3" }],
          };
        }
      },
    );
    serve({
      "https://api.ion.test/v1/assets/3813/endpoint": json({
        type: "IMAGERY",
        url: `https://assets.ion.test/3813/?key=${KEY}`,
        accessToken: HEADER,
      }),
      "https://assets.ion.test/3813/tilemapresource.xml": () =>
        new Response("<x/>"),
    });
    const imagery = await IonTmsImagery.fromIon(3813, {
      server: "https://api.ion.test/",
    });
    const first = new ImageryRequests(imagery);
    const second = new ImageryRequests(imagery);
    const scope = imagery.requestScope;
    first.release();
    expect(scope.signal.aborted).toBe(false);
    second.release();
    expect(scope.signal.aborted).toBe(true);
    // Given to another globe: a scope that isn't released, with the same root.
    const next = new ImageryRequests(imagery);
    expect(next.scope.signal.aborted).toBe(false);
    expect(composeUrl(imagery.tileResource(0, 0, 1))).toBe(
      `https://assets.ion.test/3813/1/0/1.png?key=${KEY}`,
    );
    next.release();
  });

  it("a layer that fails to construct keeps no use of its provider's scope", () => {
    const retain = vi.fn();
    const provider = {
      name: "scoped",
      tilingScheme: TilingScheme.webMercator,
      minimumLevel: 0,
      maximumLevel: 3,
      tileSize: 256,
      attributions: [],
      tileUrl: (x: number, y: number, level: number) =>
        `https://scoped.test/${level}/${x}/${y}.png`,
      requestScope: new RequestScope({}),
      tileResource: () => {
        throw new Error("not reached");
      },
      retain,
      release: () => {},
    };
    // An invalid slice count throws before the layer is used.
    expect(
      () =>
        new GlobeImagery(
          {} as never,
          {} as never,
          provider,
          {} as never,
          {} as never,
          { slices: 0 },
        ),
    ).toThrow(/slices must be a positive integer/);
    expect(retain).not.toHaveBeenCalled();
  });
});

describe("a shader's texture and reference data", () => {
  it("a texture a shader names is a scope-less asset request: its URL as given, no headers, through the host's provider", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
    const sent = serve({
      "https://cdn.test/t.png": () => new Response(new Blob(["png"])),
    });
    const image = (
      ShaderBindings.prototype as unknown as {
        image(source: string): Promise<unknown>;
      }
    ).image;
    await image.call({}, `https://cdn.test/t.png?key=${KEY}`);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.kind).toBe("asset");
    expect(sent[0]!.headers["X-Canary"]).toBeUndefined();
    expect(new URL(sent[0]!.url).searchParams.get("key")).toBe(KEY);
  });

  it("reference data is a scope-less data request by name, through the host's provider and rules", async () => {
    const sent = serve({
      "https://data.test/pack/a/b.bin": () => new Response(new Uint8Array([7])),
    });
    const provider = new HttpDataProvider("https://data.test/pack");
    expect([...(await provider.read("a/b.bin"))]).toEqual([7]);
    expect(sent.map((s) => [s.url, s.kind])).toEqual([
      ["https://data.test/pack/a/b.bin", "data"],
    ]);
    expect(leaks(sent)).toEqual([]);
  });
});

describe("a failure's message, cause and stack", () => {
  /** Everything an error says. */
  const said = (error: unknown): string => {
    const parts: string[] = [];
    for (let e: unknown = error; e instanceof Error; e = e.cause) {
      parts.push(e.name, e.message, e.stack ?? "");
    }
    return parts.join("\n");
  };

  it.each([
    ["an HTTP refusal", () => new Response(null, { status: 500 })],
    [
      "a transport that throws with the URL in its message",
      (s: { url: string }) => {
        throw new TypeError(`fetch failed: ${s.url}`);
      },
    ],
  ])(
    "%s says nothing of the root's key, header or full URL",
    async (_name, answer) => {
      const scope = new RequestScope({
        root: `https://fail.test/t/tileset.json?key=${KEY}`,
        headers: { "X-Canary": HEADER },
      });
      FetchProvider.default = new FetchProvider({
        transport: async (url) => answer({ url } as never) as Response,
      });
      const { fetchResourceBytes } =
        await import("../packages/core/src/io/requestPath.ts");
      const error = await fetchResourceBytes(
        childResource(rootResource(scope), "c.b3dm"),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FetchError);
      expect(leaks(said(error))).toEqual([]);
      expect(said(error)).not.toContain("fail.test/t/c.b3dm?");
    },
  );

  it("a redirect the provider refuses by hand fails as a network error that names no URL", async () => {
    const scope = new RequestScope({
      root: `https://fail.test/t/tileset.json?key=${KEY}`,
      headers: { "X-Canary": HEADER },
    });
    FetchProvider.default = new FetchProvider({
      transport: async (url) =>
        url.startsWith("https://fail.test/")
          ? new Response(null, {
              status: 302,
              headers: { Location: `http://fail.test/x?key=${KEY}` },
            })
          : new Response("{}"),
    });
    const error = await fetchResource(rootResource(scope)).catch(
      (e: unknown) => e,
    );
    // `timed` keeps only the error's name: the refusal's own message names
    // the URL (through `displayUrl`), and doesn't leave the fetch layer.
    expect(error).toBeInstanceOf(FetchError);
    expect((error as Error).message).toBe("network error (Error)");
    expect(leaks(said(error))).toEqual([]);
  });
});

describe("scope-less paths: the decoders' wasm, reference data, an endpoint", () => {
  it("the decoders' wasm goes through the page's relay, kind engine, with no scope", async () => {
    const sent = serve({
      "https://app.test/assets/basis.wasm": () =>
        new Response(new Uint8Array([1])),
    });
    const toPage: unknown[] = [];
    const server = new WorkerFetchServer({
      postMessage: (reply: WorkerFetchReply) => settleWorkerFetch(reply),
    });
    vi.stubGlobal("postMessage", (message: unknown) => {
      toPage.push(structuredClone(message));
      server.serve(message as never);
    });
    useBundledFetch((url) => workerFetch(url, { kind: "engine" }));
    try {
      await expect(
        readDecoderWasm(
          "basis_transcoder.wasm",
          "https://app.test/assets/basis.wasm",
          undefined,
        ),
      ).rejects.toThrow(/doesn't match its pin/);
    } finally {
      useBundledFetch((url) => engineFetch(url, { kind: "engine" }));
    }
    expect(toPage).toEqual([
      {
        fetch: expect.any(Number),
        url: "https://app.test/assets/basis.wasm",
        kind: "engine",
      },
    ]);
    expect(sent.map((s) => s.kind)).toEqual(["engine"]);
  });

  it("a resolver's asset scope sends its credential and key to its root's origin, and its endpoint's request is its own", async () => {
    const sent = serve({
      "https://h.test/a/model.glb": () => new Response("glb"),
    });
    const credential = new Credential({ headers: { "X-Canary": HEADER } });
    const scope = requestScope({
      url: new URL(`https://h.test/a/model.glb?key=${KEY}`),
      credentials: credential,
    });
    const own = rootResource(scope);
    expect(own.address).toBe("https://h.test/a/model.glb");
    expect(composeUrl(own)).toContain(`key=${KEY}`);
    await fetchResource(own, { kind: "content" });
    expect(carries(sent[0]!)).toEqual({ key: true, header: true });
  });

  it("ion's endpoint request is scope-less: its token goes to the endpoint only, and the asset's own credential and key go to its root's origin", async () => {
    const TOKEN = `canary-ion-token-${KEY}`;
    const sent = serve({
      "https://api.ion.test/v1/assets/5/endpoint": json({
        type: "3DTILES",
        url: `https://assets.ion.test/5/tileset.json?key=${KEY}`,
        accessToken: HEADER,
      }),
      "https://assets.ion.test/5/tileset.json": json({
        asset: { version: "1.1" },
      }),
    });
    const asset = await resolveIonAsset(5, {
      accessToken: TOKEN,
      server: "https://api.ion.test/",
    });
    expect(sent[0]!.kind).toBe("endpoint");
    expect(sent[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    // The asset's scope: its key and its own token to its origin; the
    // endpoint's token nowhere near it.
    const scope = new RequestScope({ root: asset.url, headers: asset.headers });
    await fetchResource(rootResource(scope), { kind: "tileset" });
    const root = sent.at(-1)!;
    expect(new URL(root.url).searchParams.get("key")).toBe(KEY);
    expect(root.headers.Authorization).toBe(`Bearer ${HEADER}`);
    expect(JSON.stringify(root)).not.toContain(TOKEN);
  });
});
