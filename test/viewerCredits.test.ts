// A tileset's attributions belong to the tileset, so a Viewer credits what is
// drawn in its world whoever added it: `world.add` as much as
// `viewer.addTileset`. They go away with the last item. A real Viewer over
// a fake DOM and the fake device of test/fakeGpu.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Attribution } from "../packages/core/src/io/attribution.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { Viewer } from "../packages/ui/src/Viewer.ts";
import { fakeDevice, fakeEngine } from "./fakeGpu.ts";

const URL_ = "https://tiles.test/credit/tileset.json";
const LOGO: Attribution = { html: "<b>Logo</b>", collapsible: false };
const NOTICE: Attribution = { html: "A notice", collapsible: true };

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

let engine: Engine;
let viewer: Viewer;

beforeEach(async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          asset: { version: "1.1" },
          geometricError: 1,
          root: {
            geometricError: 0,
            refine: "REPLACE",
            boundingVolume: { sphere: [6_378_137, 0, 0, 10] },
          },
        }),
        { headers: { "Content-Type": "application/json" } },
      ),
  );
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
  engine = await fakeEngine();
  const { Viewer } = await import("../packages/ui/src/Viewer.ts");
  viewer = await Viewer.create(element() as HTMLElement, {
    engine,
    globe: false,
    imagery: false,
    credits: false,
    timeControls: false,
    warningNotice: false,
    stars: false,
    moon: false,
    cityLights: false,
  });
});
afterEach(() => {
  viewer.destroy();
  engine.stop();
  vi.unstubAllGlobals();
});

describe("a Viewer credits the content in its world", () => {
  it("a world.add item's attributions appear, and go with its last item", async () => {
    const tileset = await engine.loadTileset(URL_, {
      attributions: [LOGO, NOTICE],
    });
    expect(tileset.attributions).toEqual([LOGO, NOTICE]);
    expect(viewer.credits().attributions).toEqual([]);
    const first = viewer.world.add(tileset);
    const second = viewer.world.add(tileset, { opacity: 0.5 });
    expect(viewer.credits().attributions).toEqual([LOGO, NOTICE]);
    first.remove();
    // Still drawn by one item: still credited, once.
    expect(viewer.credits().attributions).toEqual([LOGO, NOTICE]);
    second.remove();
    expect(viewer.credits().attributions).toEqual([]);
    engine.removeTileset(tileset);
  });

  it("an item shown in no view doesn't credit, and a tileset without attributions adds none", async () => {
    const tileset = await engine.loadTileset(URL_, { attributions: [LOGO] });
    const item = viewer.world.add(tileset, { viewMask: 0 });
    expect(viewer.credits().attributions).toEqual([]);
    item.viewMask = 0xffffffff;
    expect(viewer.credits().attributions).toEqual([LOGO]);
    item.remove();
    const plain = await engine.loadTileset(URL_);
    viewer.world.add(plain);
    expect(viewer.credits().attributions).toEqual([]);
    engine.removeTileset(tileset);
    engine.removeTileset(plain);
  });

  it("viewer.addTileset's tileset carries the attributions it was given, and viewer.remove ends them", async () => {
    const tileset = await viewer.addTileset(URL_, { attributions: [LOGO] });
    expect(viewer.credits().attributions).toEqual([LOGO]);
    viewer.remove(tileset);
    expect(viewer.credits().attributions).toEqual([]);
  });

  it("credits follow what is visible: not a hidden or transparent item, nor a mask naming no view of the viewer", async () => {
    const tileset = await engine.loadTileset(URL_, { attributions: [LOGO] });
    const item = viewer.world.add(tileset);
    expect(viewer.credits().attributions).toEqual([LOGO]);
    item.show = false;
    expect(viewer.credits().attributions).toEqual([]);
    item.show = true;
    item.opacity = 0;
    expect(viewer.credits().attributions).toEqual([]);
    item.opacity = 0.5;
    expect(viewer.credits().attributions).toEqual([LOGO]);
    // A view of the engine's, which the viewer doesn't draw.
    const mine = engine.viewBit(viewer.view);
    const other = (mine << 1) >>> 0;
    item.viewMask = other;
    expect(viewer.credits().attributions).toEqual([]);
    item.viewMask = mine;
    expect(viewer.credits().attributions).toEqual([LOGO]);
    tileset.show = false;
    expect(viewer.credits().attributions).toEqual([]);
    engine.removeTileset(tileset);
  });

  it("the inspector lists a tileset added by world.add, once", async () => {
    // Tiles known, summed over the tilesets inspected: one tileset's is `one`.
    const known = () =>
      (viewer.inspectable("viewer").snapshot() as { tiles?: { known: number } })
        .tiles?.known;
    const loaded = await engine.loadTileset(URL_);
    viewer.world.add(loaded);
    viewer.world.add(loaded, { opacity: 0.5 });
    const one = known()!;
    expect(one).toBeGreaterThan(0);
    const added = await viewer.addTileset(URL_);
    expect(known()).toBe(2 * one);
    viewer.remove(added);
    expect(known()).toBe(one);
    engine.removeTileset(loaded);
    expect(known()).toBeUndefined();
  });
});

describe("viewer.addTileset's headers (CS-1626)", () => {
  it("an ion asset with headers is refused by the Viewer, before ion is asked, naming no internal option", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const error = (await viewer
      .addTileset({ ion: 96188 }, { headers: { "X-Test": "1" } })
      .then(
        () => undefined,
        (e: unknown) => e,
      )) as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(
      /^Viewer\.addTileset: ion asset 96188 brings its own credentials/,
    );
    expect(error.message).not.toMatch(/requestScope/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("a URL's tileset still takes headers", async () => {
    const tileset = await viewer.addTileset(URL_, {
      headers: { "X-Test": "1" },
    });
    viewer.remove(tileset);
  });

  it("a URL reference's headers go only to its own origin: a resolver that answers with another origin is refused", async () => {
    const own = await viewer.addTileset(
      { url: URL_ },
      { headers: { "X-Test": "1" } },
    );
    viewer.remove(own);
    const { defineResolver } =
      await import("../packages/core/src/source/resolvers.ts");
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const moving = defineResolver({
      id: "moving",
      accepts: (ref) => "url" in ref,
      resolve: async () => ({
        url: new URL("https://elsewhere.test/tileset.json"),
        credits: [],
      }),
    });
    const other = await Viewer.create(element() as HTMLElement, {
      engine,
      globe: false,
      imagery: false,
      credits: false,
      timeControls: false,
      warningNotice: false,
      stars: false,
      moon: false,
      cityLights: false,
      content: { id: "moving", resolvers: [moving] },
    });
    try {
      await expect(
        other.addTileset({ url: URL_ }, { headers: { "X-Test": "1" } }),
      ).rejects.toThrow(
        /^Viewer\.addTileset: the reference resolved to another origin or brings its own credentials or fetch provider; headers can't be given with it$/,
      );
      // Without headers it loads where the resolver says.
      const moved = await other.addTileset({ url: URL_ });
      expect(moved.url).toBe("https://elsewhere.test/tileset.json");
      other.remove(moved);
    } finally {
      other.destroy();
    }
  });

  it("a URL reference's headers never reach a resolver's own fetch provider: one that answers with `fetch` is refused (CS-1564)", async () => {
    const { defineResolver } =
      await import("../packages/core/src/source/resolvers.ts");
    const { FetchProvider } =
      await import("../packages/core/src/io/fetchProvider.ts");
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const seen: { url: string; headers: string }[] = [];
    const provider = new FetchProvider({
      transport: async (url, init) => {
        seen.push({
          url,
          headers: JSON.stringify([...new Headers(init?.headers).entries()]),
        });
        return new Response(
          JSON.stringify({
            asset: { version: "1.1" },
            geometricError: 1,
            root: {
              geometricError: 0,
              refine: "REPLACE",
              boundingVolume: { sphere: [6_378_137, 0, 0, 10] },
            },
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    });
    // The same origin as the reference, and no credential: only its
    // provider would carry the caller's headers away.
    const providing = defineResolver({
      id: "providing",
      accepts: (ref) => "url" in ref,
      resolve: async () => ({
        url: new URL(URL_),
        credits: [],
        fetch: provider,
      }),
    });
    const other = await Viewer.create(element() as HTMLElement, {
      engine,
      globe: false,
      imagery: false,
      credits: false,
      timeControls: false,
      warningNotice: false,
      stars: false,
      moon: false,
      cityLights: false,
      content: { id: "providing", resolvers: [providing] },
    });
    try {
      await expect(
        other.addTileset(
          { url: URL_ },
          { headers: { "X-Test": "canary-header-7c2e" } },
        ),
      ).rejects.toThrow(
        /^Viewer\.addTileset: the reference resolved to another origin or brings its own credentials or fetch provider; headers can't be given with it$/,
      );
      expect(seen).toEqual([]);
      // Without headers it loads through the resolver's provider.
      const loaded = await other.addTileset({ url: URL_ });
      expect(seen.map((s) => s.url)).toContain(URL_);
      expect(seen.some((s) => s.headers.includes("canary"))).toBe(false);
      other.remove(loaded);
    } finally {
      other.destroy();
    }
  });
});
