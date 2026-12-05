// The Viewer's default content as a profile (CS-269 round 2,
// docs/design/content-profiles.md): with no profile it shows the offline
// one and makes no request for content; a piece that fails warns once,
// naming its role and nothing else, and the Viewer goes on; a detached
// `create` builds a Viewer; a `create` that fails destroys the engine it
// made; and two Viewers with two profiles share one engine. A real Viewer
// over a fake DOM and the fake device of test/fakeGpu.ts; no network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AssetRef,
  ContentProfile,
  ResolvedAsset,
} from "../packages/core/src/index.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { defineResolver } from "../packages/core/src/source/resolvers.ts";
import {
  FetchError,
  type FetchFailure,
} from "../packages/core/src/io/fetchFailure.ts";
import type {
  Viewer,
  ViewerOptions,
  ViewerWarning,
} from "../packages/ui/src/Viewer.ts";
import { contentFailureReason } from "../packages/ui/src/viewerContent.ts";
import { fakeDevice, fakeEngine } from "./fakeGpu.ts";

const CANARY = "canary-url-secret-3d9f";

function element(): unknown {
  const device = fakeDevice({});
  const el = {
    style: {},
    dataset: {},
    width: 300,
    height: 150,
    clientWidth: 300,
    clientHeight: 150,
    append: () => {},
    remove: () => {},
    addEventListener: () => {},
    getContext: () => ({
      configure: () => {},
      unconfigure: () => {},
      getCurrentTexture: () =>
        device.createTexture({
          size: [el.width, el.height],
          format: "bgra8unorm",
          usage: 0x10,
        }),
    }),
    getBoundingClientRect: () =>
      ({ left: 0, top: 0, width: 300, height: 150 }) as DOMRect,
  };
  return el;
}

/** Every request the page makes, by URL. */
let requests: string[] = [];
const TILESET = {
  asset: { version: "1.1" },
  geometricError: 1,
  root: {
    geometricError: 0,
    refine: "REPLACE",
    boundingVolume: { sphere: [6_378_137, 0, 0, 10] },
  },
};

beforeEach(() => {
  requests = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    requests.push(String(input instanceof Request ? input.url : input));
    return new Response(JSON.stringify(TILESET), {
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("document", { createElement: () => element() });
  vi.stubGlobal("getComputedStyle", () => ({ position: "relative" }));
  vi.stubGlobal("devicePixelRatio", 1);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A Viewer's options, quiet but for what a case asks. */
const quiet: ViewerOptions = {
  credits: false,
  timeControls: false,
  warningNotice: false,
  stars: false,
};

/** Settles the Viewer's pending loads. */
const settle = async (viewer: Viewer) => {
  await viewer.ready;
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
};

describe("a Viewer's content profile", () => {
  let engine: Engine;
  beforeEach(async () => {
    engine = await fakeEngine();
  });
  afterEach(() => engine.stop());

  it("with none, shows the offline profile: the ellipsoid, no content request and no warning", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: "terrain",
    });
    await settle(viewer);
    expect(viewer.globe).toBeDefined();
    expect(viewer.warnings).toEqual([]);
    expect(requests.filter((url) => !url.includes("moonSmall"))).toEqual([]);
    viewer.destroy();
  });

  it("warns once for a piece that fails, naming its role and not its reference, URL or error, and goes on", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const failing = () =>
      Promise.reject(new Error(`https://secret.test/?key=${CANARY}`));
    const profile: ContentProfile = {
      id: "broken",
      resolvers: [],
      globe: { terrain: failing, imagery: [failing] },
      nightLights: failing,
      moonMap: failing,
    };
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: "terrain",
      content: profile,
    });
    await settle(viewer);
    const kinds = viewer.warnings.map((w) => w.kind);
    expect(kinds).toEqual([
      "contentFailed",
      "contentFailed",
      "contentFailed",
      "contentFailed",
    ]);
    const text = viewer.warnings.map((w) => w.message).join("\n");
    expect(text).toMatch(/terrain/);
    expect(text).toMatch(/imagery/);
    expect(text).toMatch(/night lights/);
    expect(text).toMatch(/Moon map/);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain("secret.test");
    // The globe stands, the ellipsoid in the terrain's place.
    expect(viewer.globe).toBeDefined();
    // The terrain failing again doesn't warn again.
    await viewer.setGlobe("terrain");
    expect(viewer.warnings).toHaveLength(4);
    viewer.destroy();
  });

  const ROLES = ["terrain", "imagery", "nightLights", "moonMap"] as const;
  const PIECE_WORDS = {
    terrain: /terrain/,
    imagery: /imagery/,
    nightLights: /night lights/,
    moonMap: /Moon map/,
    tileset: /tileset/,
  };
  const CASES: Array<{
    name: string;
    failure: FetchFailure | undefined;
    reason: string;
    says: RegExp;
  }> = [
    {
      name: "401",
      failure: { kind: "http", status: 401, source: "endpoint" },
      reason: "refused",
      says: /Check the token/,
    },
    {
      name: "403",
      failure: { kind: "http", status: 403, source: "endpoint" },
      reason: "refused",
      says: /Check the token/,
    },
    {
      name: "404",
      failure: { kind: "http", status: 404, source: "endpoint" },
      reason: "notInAccount",
      says: /Add the asset to the account, or use a token whose account has it/,
    },
    {
      name: "a network failure",
      failure: { kind: "network" },
      reason: "unreachable",
      says: /Try again/,
    },
    {
      name: "a timeout",
      failure: { kind: "timeout", phase: "ttfb" },
      reason: "unreachable",
      says: /Try again/,
    },
    {
      name: "a 404 from a later request",
      failure: { kind: "http", status: 404 },
      reason: "other",
      says: /didn't load, so the Viewer goes on without it/,
    },
    {
      name: "a 401 from a later request",
      failure: { kind: "http", status: 401 },
      reason: "other",
      says: /didn't load, so the Viewer goes on without it/,
    },
    {
      name: "a 500",
      failure: { kind: "http", status: 500 },
      reason: "other",
      says: /didn't load, so the Viewer goes on without it/,
    },
    {
      name: "an error that isn't a request's",
      failure: undefined,
      reason: "other",
      says: /didn't load, so the Viewer goes on without it/,
    },
  ];

  it.each(CASES)(
    `words each role's warning for $name: its reason and action, never a URL, asset ID or token`,
    async (c) => {
      const { Viewer } = await import("../packages/ui/src/Viewer.ts");
      // The error's own text holds a URL, an asset ID and a token: none may reach the warning.
      const text = `ion asset 2684829 at https://secret.test/v1/assets/2684829/endpoint?key=${CANARY} Bearer ${CANARY}`;
      const failing = () =>
        Promise.reject(
          c.failure ? new FetchError(c.failure, text) : new Error(text),
        );
      const heard: ViewerWarning[] = [];
      const viewer = await Viewer.create(element() as HTMLElement, {
        ...quiet,
        engine,
        globe: "terrain",
        content: {
          id: "refused",
          resolvers: [],
          globe: { terrain: failing, imagery: [failing] },
          nightLights: failing,
          moonMap: failing,
        },
      });
      viewer.events.on("warning", (w) => heard.push(w));
      await settle(viewer);
      const all = [...viewer.warnings];
      expect(all.map((w) => w.role).sort()).toEqual([...ROLES].sort());
      for (const warning of all) {
        const role = warning.role!;
        expect(warning.kind).toBe("contentFailed");
        expect(warning.reason).toBe(c.reason);
        expect(warning.message).toMatch(PIECE_WORDS[role]);
        expect(warning.message).toMatch(c.says);
        expect(warning.message).not.toContain(CANARY);
        expect(warning.message).not.toContain("secret.test");
        expect(warning.message).not.toContain("2684829");
        expect(warning.message).not.toMatch(/https?:|Bearer|key=/);
      }
      viewer.destroy();
    },
  );

  it("reads the reason from the request path's status, never from a message", () => {
    // A message that says 401 on an error that isn't a request's failure.
    expect(contentFailureReason(new Error("terrain layer.json: 401"))).toBe(
      "other",
    );
    expect(contentFailureReason(undefined)).toBe("other");
    expect(
      contentFailureReason(
        new FetchError({ kind: "http", status: 404, source: "endpoint" }, "x"),
      ),
    ).toBe("notInAccount");
    expect(
      contentFailureReason(new FetchError({ kind: "http", status: 404 }, "x")),
    ).toBe("other");
    // A loader that names its file around the request's failure.
    expect(
      contentFailureReason(
        new Error("tile map", {
          cause: new FetchError(
            { kind: "http", status: 403, source: "endpoint" },
            "x",
          ),
        }),
      ),
    ).toBe("refused");
    // A cancel is no reason.
    expect(
      contentFailureReason(new DOMException("canceled", "AbortError")),
    ).toBe("other");
  });

  it("keeps the status of a terrain whose layer.json the server refused, but names no token or account", async () => {
    const { QuantizedMeshTerrain } =
      await import("../packages/core/src/globe/TerrainProvider.ts");
    for (const status of [401, 403, 404, 500]) {
      vi.stubGlobal("fetch", async () => new Response("no", { status }));
      const error = await QuantizedMeshTerrain.fromUrl(
        "https://terrain.test/layer.json",
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FetchError);
      expect((error as FetchError).failure.status).toBe(status);
      expect(contentFailureReason(error)).toBe("other");
    }
  });

  /** A Viewer over `content`, settled; its warnings, then destroyed. */
  async function warningsFor(content: ContentProfile) {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: "terrain",
      content,
    });
    await settle(viewer);
    const all = [...viewer.warnings];
    viewer.destroy();
    return all;
  }

  const ACCOUNT = /account|Check the token/;

  it("reads other for a plain-URL terrain whose layer.json answers 404, with no account wording", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    const all = await warningsFor({
      id: "plain",
      resolvers: [],
      globe: { terrain: { url: "https://terrain.test/" } },
    });
    const terrain = all.filter((w) => w.role === "terrain");
    expect(terrain).toHaveLength(1);
    expect(terrain[0]!.reason).toBe("other");
    expect(terrain[0]!.message).not.toMatch(ACCOUNT);
  });

  it("reads other for a Bing metadata 401 and an ion tile map 404 after a good endpoint, and the endpoint's own answers by status", async () => {
    const { BingImagery, IonTmsImagery } =
      await import("../packages/ion/src/ionImagery.ts");
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
      });
    for (const [endpointStatus, reason] of [
      [undefined, "other"],
      [401, "refused"],
      [403, "refused"],
      [404, "notInAccount"],
    ] as const) {
      for (const make of ["bing", "tms"] as const) {
        vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
          const url = String(input instanceof Request ? input.url : input);
          if (url.includes("/endpoint")) {
            return endpointStatus
              ? new Response("no", { status: endpointStatus })
              : json(
                  make === "bing"
                    ? {
                        type: "IMAGERY",
                        externalType: "BING",
                        options: { url: "https://bing.test/", key: CANARY },
                      }
                    : {
                        type: "IMAGERY",
                        url: "https://tiles.test/map/",
                        accessToken: CANARY,
                      },
                );
          }
          return new Response("no", { status: make === "bing" ? 401 : 404 });
        });
        const load = () =>
          make === "bing"
            ? BingImagery.fromIon(2, { accessToken: CANARY })
            : IonTmsImagery.fromIon(3812, { accessToken: CANARY });
        const all = await warningsFor({
          id: "ion",
          resolvers: [],
          globe: { imagery: [load] },
        });
        const imagery = all.filter((w) => w.role === "imagery");
        expect(imagery).toHaveLength(1);
        expect(imagery[0]!.reason).toBe(reason);
        if (reason === "other") {
          expect(imagery[0]!.message).not.toMatch(ACCOUNT);
        }
        expect(imagery[0]!.message).not.toContain(CANARY);
      }
    }
  });

  it("opens addTileset's references with its resolvers first, two Viewers with two profiles on one engine", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const catalog = (host: string) =>
      defineResolver({
        id: "assets",
        accepts: "assets",
        resolve: (ref: AssetRef) =>
          Promise.resolve({
            kind: "3d-tiles",
            url: new URL(
              `https://${host}/${"id" in ref ? ref.id : ""}/tileset.json`,
            ),
            credits: [{ html: host }],
          } satisfies ResolvedAsset),
      });
    const a = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "a", resolvers: [catalog("a.test")] },
    });
    const b = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "b", resolvers: [catalog("b.test")] },
    });
    const fromA = await a.addTileset({ resolver: "assets", id: "city" });
    const fromB = await b.addTileset({ resolver: "assets", id: "city" });
    expect(fromA.url).toBe("https://a.test/city/tileset.json");
    expect(fromB.url).toBe("https://b.test/city/tileset.json");
    expect(fromA.attributions).toEqual([
      { html: "a.test", collapsible: false },
    ]);
    // Neither profile's resolver joined the shared engine.
    await expect(
      engine.sources.resolve({ resolver: "assets", id: "city" }),
    ).rejects.toThrow(/no resolver accepts/);
    a.destroy();
    b.destroy();
  });

  it("loads a tileset through the fetch provider its resolver's asset carries, and no request reaches the page's", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const { FetchProvider } =
      await import("../packages/core/src/io/fetchProvider.ts");
    const own: string[] = [];
    const provider = new FetchProvider({
      transport: async (url) => {
        own.push(url);
        return new Response(JSON.stringify(TILESET), {
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    const folder = defineResolver({
      id: "files",
      accepts: "files",
      resolve: () =>
        Promise.resolve({
          kind: "3d-tiles",
          url: new URL("https://folder-a1b2.folder.invalid/city/tileset.json"),
          credits: [],
          fetch: provider,
        } satisfies ResolvedAsset),
    });
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "folder", resolvers: [folder] },
    });
    await viewer.addTileset({ resolver: "files", id: "city" });
    await settle(viewer);
    expect(own).toContain(
      "https://folder-a1b2.folder.invalid/city/tileset.json",
    );
    expect(requests.filter((url) => url.includes("folder.invalid"))).toEqual(
      [],
    );
    viewer.destroy();
  });

  it("loads terrain through the fetch provider its resolver's asset carries, and no request reaches the page's", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const { FetchProvider } =
      await import("../packages/core/src/io/fetchProvider.ts");
    const LAYER = "https://folder-c3d4.folder.invalid/world/layer.json";
    const own: string[] = [];
    const provider = new FetchProvider({
      transport: async (url) => {
        own.push(url);
        return url === LAYER
          ? new Response(
              JSON.stringify({
                tilejson: "2.1.0",
                format: "quantized-mesh-1.0",
                version: "1.0.0",
                scheme: "tms",
                tiles: ["{z}/{x}/{y}.terrain"],
                projection: "EPSG:4326",
                available: [[{ startX: 0, startY: 0, endX: 1, endY: 0 }]],
              }),
              { headers: { "Content-Type": "application/json" } },
            )
          : new Response("no", { status: 404 });
      },
    });
    const folder = defineResolver({
      id: "files",
      accepts: "files",
      resolve: () =>
        Promise.resolve({
          kind: "quantized-mesh",
          url: new URL(LAYER),
          credits: [],
          fetch: provider,
        } satisfies ResolvedAsset),
    });
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: "terrain",
      content: {
        id: "folder",
        resolvers: [folder],
        globe: { terrain: { resolver: "files", id: "world" } },
      },
    });
    await settle(viewer);
    expect(own[0]).toBe(LAYER);
    expect(requests.filter((url) => url.includes("folder.invalid"))).toEqual(
      [],
    );
    expect(viewer.warnings.filter((w) => w.role === "terrain")).toEqual([]);
    viewer.destroy();
  });

  it("refuses a reference that isn't 3D Tiles", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const terrain = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () =>
        Promise.resolve({
          kind: "quantized-mesh",
          url: new URL("https://a.test/terrain/layer.json"),
          credits: [],
        } satisfies ResolvedAsset),
    });
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "a", resolvers: [terrain] },
    });
    await expect(
      viewer.addTileset({ resolver: "assets", id: "terrain" }),
    ).rejects.toThrow(/quantized-mesh content, not 3D Tiles/);
    viewer.destroy();
  });

  const TILESET_CASES = CASES.filter((c) =>
    ["401", "404", "a network failure", "a 500"].includes(c.name),
  );
  it.each(TILESET_CASES)(
    `warns with the tileset role and its reason when a reference fails with $name, naming no URL, asset ID or token (CS-1740)`,
    async (c) => {
      const { Viewer } = await import("../packages/ui/src/Viewer.ts");
      const text = `ion asset 96188 at https://secret.test/v1/assets/96188/endpoint?key=${CANARY} Bearer ${CANARY}`;
      const refusing = defineResolver({
        id: "assets",
        accepts: "assets",
        resolve: () =>
          Promise.reject(
            c.failure ? new FetchError(c.failure, text) : new Error(text),
          ),
      });
      const viewer = await Viewer.create(element() as HTMLElement, {
        ...quiet,
        engine,
        globe: false,
        content: { id: "refused", resolvers: [refusing] },
      });
      const heard: ViewerWarning[] = [];
      viewer.events.on("warning", (w) => heard.push(w));
      // The call still rejects, for the caller's own handling.
      await expect(
        viewer.addTileset({ resolver: "assets", id: "city" }),
      ).rejects.toThrow();
      expect(heard).toHaveLength(1);
      const [warning] = heard;
      expect(warning).toMatchObject({
        kind: "contentFailed",
        role: "tileset",
        reason: c.reason,
      });
      expect(warning!.message).toMatch(/tileset/);
      expect(warning!.message).toMatch(c.says);
      expect(warning!.message).not.toContain(CANARY);
      expect(warning!.message).not.toContain("96188");
      expect(warning!.message).not.toMatch(/https?:|Bearer|key=/);
      viewer.destroy();
    },
  );

  it("warns once per failed tileset, each with its own reason and no URL, asset ID or token (CS-1740)", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const failures = [
      new FetchError(
        { kind: "http", status: 401, source: "endpoint" },
        `https://secret.test/96188?key=${CANARY}`,
      ),
      new FetchError(
        { kind: "network" },
        `https://secret.test/1?key=${CANARY}`,
      ),
    ];
    let call = 0;
    const refusing = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () => Promise.reject(failures[call++ % failures.length]),
    });
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "refused", resolvers: [refusing] },
    });
    for (const id of ["a", "b", "a"]) {
      await expect(
        viewer.addTileset({ resolver: "assets", id }),
      ).rejects.toThrow();
    }
    // Three failures, three warnings (a retry that fails again is a new one).
    expect(viewer.warnings.map((w) => w.reason)).toEqual([
      "refused",
      "unreachable",
      "refused",
    ]);
    expect(viewer.warnings.every((w) => w.role === "tileset")).toBe(true);
    expect(viewer.warnings[0]!.message).not.toBe(viewer.warnings[1]!.message);
    for (const w of viewer.warnings) {
      expect(w.message).not.toContain(CANARY);
      expect(w.message).not.toMatch(/https?:|96188|key=/);
    }
    viewer.destroy();
  });

  it("doesn't warn for a tileset URL that fails, or for an aborted load", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const aborting = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () => Promise.reject(new DOMException("aborted", "AbortError")),
    });
    const viewer = await Viewer.create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
      content: { id: "a", resolvers: [aborting] },
    });
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    await expect(
      viewer.addTileset("https://a.test/missing/tileset.json"),
    ).rejects.toThrow();
    await expect(
      viewer.addTileset({ resolver: "assets", id: "city" }),
    ).rejects.toThrow();
    expect(viewer.warnings).toEqual([]);
    viewer.destroy();
  });

  it("a detached create builds a Viewer", async () => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const { create } = Viewer;
    const viewer = await create(element() as HTMLElement, {
      ...quiet,
      engine,
      globe: false,
    });
    expect(viewer).toBeInstanceOf(Viewer);
    viewer.destroy();
  });
});

describe("a create that fails", () => {
  it("destroys the engine it made for itself", async () => {
    const made = await fakeEngine(); // installs the fake device
    made.stop();
    made.destroy();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const destroyed = vi.spyOn(Engine.prototype, "destroy");
    vi.stubGlobal("getComputedStyle", () => {
      throw new Error("no layout");
    });
    await expect(
      Viewer.create(element() as HTMLElement, {
        ...quiet,
        engine: { limits: "adapter" },
        globe: false,
      }),
    ).rejects.toThrow("no layout");
    expect(destroyed).toHaveBeenCalledOnce();
  });

  it("leaves a shared engine alone", async () => {
    const engine = await fakeEngine();
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const destroyed = vi.spyOn(engine, "destroy");
    vi.stubGlobal("getComputedStyle", () => {
      throw new Error("no layout");
    });
    await expect(
      Viewer.create(element() as HTMLElement, {
        ...quiet,
        engine,
        globe: false,
      }),
    ).rejects.toThrow("no layout");
    expect(destroyed).not.toHaveBeenCalled();
    engine.stop();
  });
});
