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
import type { Viewer, ViewerOptions } from "../packages/ui/src/Viewer.ts";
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
