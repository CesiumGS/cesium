// What the public declarations say about views and anchors, pinned (CS-1487):
// `Engine.viewBit` is the mask `1 << n`, the key of `TilesetStats.selected`
// is that `n`, a disabled view selects and fetches nothing, `addAnchor`'s
// names needn't be unique, and `EngineOptions.maxViews` defaults to 16 and
// is capped at 32 by the mask. The fake engine of test/fakeGpu.ts; a stubbed
// `fetch` serves tileset.json and `engine.loadGltf` answers with one triangle.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import { Engine } from "../packages/core/src/scene/Engine.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const URL_ = "https://tiles.test/views/tileset.json";

const TILESET = {
  asset: { version: "1.1" },
  geometricError: 100,
  root: {
    geometricError: 0,
    refine: "REPLACE",
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 0, 1],
    boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] },
    content: { uri: "tile.gltf" },
  },
};

function triangle(): GltfAsset {
  return {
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
  };
}

let engine: Engine;
const views: View[] = [];
const worlds: World[] = [];

beforeAll(async () => {
  engine = await fakeEngine();
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  for (const view of views.splice(0)) {
    engine.removeView(view);
  }
  for (const world of worlds.splice(0)) {
    engine.removeWorld(world);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function newWorld(): World {
  const world = engine.createWorld();
  worlds.push(world);
  return world;
}

function newView(world: World): View {
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  // 2 m above the tile's box, looking along the tile: it is selected.
  view.camera.position.set([R + 2, 0, 0]);
  view.camera.direction.set([0, 0, 1]);
  view.camera.orient(Float64Array.of(1, 0, 0));
  view.camera.version++;
  views.push(view);
  return view;
}

function serveTileset() {
  const loads = vi
    .spyOn(engine, "loadGltf")
    .mockImplementation(async () => triangle());
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    fetched.push(url);
    return url === URL_
      ? new Response(JSON.stringify(TILESET), {
          headers: { "Content-Type": "application/json" },
        })
      : new Response("not found", { status: 404 });
  });
  return { fetched, loads };
}

const frames = async (count = 12) => {
  for (let i = 0; i < count; i++) {
    engine.renderFrame();
    await vi.advanceTimersByTimeAsync(1);
  }
};

describe("Engine.viewBit and the view's number", () => {
  // Numbers are handed out lowest first only on an engine that has never
  // freed one: a freed number is the next one reused. So a fresh engine each.
  let fresh: Engine;
  beforeEach(async () => {
    fresh = await Engine.create({ limits: "adapter" });
  });
  afterEach(() => {
    fresh.destroy();
  });
  it("is the mask 1 << n, an unsigned integer, and n counts up from 0", () => {
    const world = fresh.createWorld();
    const a = fresh.addView({ target: new OffscreenTarget(8, 8), world });
    const b = fresh.addView({ target: new OffscreenTarget(8, 8), world });
    const c = fresh.addView({ target: new OffscreenTarget(8, 8), world });
    const bits = [a, b, c].map((v) => fresh.viewBit(v));
    // Added in order, the free numbers are handed out lowest first.
    expect(bits).toEqual([1, 2, 4]);
    // The number n, as the docs derive it from the bit.
    expect(bits.map((bit) => 31 - Math.clz32(bit))).toEqual([0, 1, 2]);
    // Views combine with `|` and test with `&`.
    const mask = (fresh.viewBit(a) | fresh.viewBit(c)) >>> 0;
    expect((mask & fresh.viewBit(b)) !== 0).toBe(false);
    expect((mask & fresh.viewBit(c)) !== 0).toBe(true);
  });

  it("view 31's bit is 2 ** 31, not a negative number, and a 33rd view throws whatever maxViews says", async () => {
    // The fake navigator is installed by `fakeEngine` in `beforeAll`.
    const wide = await Engine.create({ limits: "adapter", maxViews: 40 });
    const world = wide.createWorld();
    const all: View[] = [];
    for (let i = 0; i < 32; i++) {
      all.push(wide.addView({ target: new OffscreenTarget(8, 8), world }));
    }
    expect(wide.viewBit(all[31]!)).toBe(2 ** 31);
    expect(() =>
      wide.addView({ target: new OffscreenTarget(8, 8), world }),
    ).toThrow("At most 32 views can have view masks.");
    for (const view of all) {
      wide.removeView(view);
    }
    wide.destroy();
  });

  it("a removed view's number is the next one reused", () => {
    const world = fresh.createWorld();
    const add = () =>
      fresh.addView({ target: new OffscreenTarget(8, 8), world });
    const a = add();
    const b = add();
    expect(fresh.viewBit(b)).toBe(2);
    fresh.removeView(b);
    const c = add();
    expect(fresh.viewBit(c)).toBe(2);
    expect(fresh.viewBit(a)).toBe(1);
    fresh.removeView(a);
    fresh.removeView(c);
    // Last freed, first reused: c's number (1), then a's (0).
    expect(fresh.viewBit(add())).toBe(2);
    expect(fresh.viewBit(add())).toBe(1);
  });

  it("a removed view's bit, and a never-added view's, is 0: no view's", () => {
    const world = fresh.createWorld();
    const a = fresh.addView({ target: new OffscreenTarget(8, 8), world });
    const b = fresh.addView({ target: new OffscreenTarget(8, 8), world });
    fresh.removeView(b);
    expect(fresh.viewBit(b)).toBe(0);
    const stranger = engine.addView({
      target: new OffscreenTarget(8, 8),
      world: newWorld(),
    });
    engine.removeView(stranger);
    expect(fresh.viewBit(stranger)).toBe(0);
    expect(fresh.viewBit(a)).toBe(1);
  });
});

describe("TilesetStats.selected is keyed by the view's number", () => {
  it("has an entry for each enabled view, under 31 - clz32(viewBit)", async () => {
    serveTileset();
    const world = newWorld();
    const first = newView(world);
    const second = newView(world);
    const tileset = await engine.addTileset(world, URL_);
    await frames();
    const key = (view: View) => 31 - Math.clz32(engine.viewBit(view));
    expect([...tileset.stats.selected.keys()].sort()).toEqual(
      [key(first), key(second)].sort(),
    );
    expect(tileset.stats.selected.get(key(first))).toBe(1);
    // A view of another world has no entry.
    const other = newView(newWorld());
    await frames(4);
    expect(tileset.stats.selected.has(key(other))).toBe(false);
    engine.removeTileset(tileset);
  });
});

describe("a disabled View (View.enabled)", () => {
  it("selects nothing and fetches no content, and selects again once enabled", async () => {
    const { loads } = serveTileset();
    const world = newWorld();
    const view = newView(world);
    const bit = engine.viewBit(view);
    view.enabled = false;
    const tileset = await engine.addTileset(world, URL_);
    await frames();
    const key = 31 - Math.clz32(engine.viewBit(view));
    expect(tileset.stats.selected.has(key)).toBe(false);
    expect(tileset.stats.requestsTotal).toBe(0);
    expect(loads).not.toHaveBeenCalled();
    expect(tileset.root.viewMask).toBe(0);
    // It keeps its place and bit while disabled.
    expect(engine.viewBit(view)).toBe(bit);
    view.enabled = true;
    await frames();
    expect(tileset.stats.selected.get(key)).toBe(1);
    expect(loads).toHaveBeenCalled();
    expect(tileset.root.viewMask & engine.viewBit(view)).not.toBe(0);
    engine.removeTileset(tileset);
  });

  it("drops its mask bit and entry at once when disabled, and keeps what is loaded", async () => {
    serveTileset();
    const world = newWorld();
    const view = newView(world);
    const tileset = await engine.addTileset(world, URL_);
    await frames();
    const key = 31 - Math.clz32(engine.viewBit(view));
    expect(tileset.stats.selected.get(key)).toBe(1);
    const loaded = tileset.stats.loaded;
    expect(loaded).toBeGreaterThan(0);
    view.enabled = false;
    await frames(4);
    expect(tileset.stats.selected.has(key)).toBe(false);
    expect(tileset.root.viewMask).toBe(0);
    // The content stays in the cache until the cache needs the room.
    expect(tileset.stats.loaded).toBe(loaded);
    engine.removeTileset(tileset);
  });

  it("still counts toward maxViews", async () => {
    const one = await Engine.create({ limits: "adapter", maxViews: 1 });
    const world = one.createWorld();
    const view = one.addView({ target: new OffscreenTarget(8, 8), world });
    view.enabled = false;
    expect(one.views).toContain(view);
    expect(() =>
      one.addView({ target: new OffscreenTarget(8, 8), world }),
    ).toThrow("At most 1 views are supported.");
    one.destroy();
  });
});

describe("World.addAnchor's names", () => {
  it("needn't be unique: each call makes its own anchor", () => {
    const world = newWorld();
    const a = world.addAnchor("site");
    const b = world.addAnchor("site");
    expect(a.name).toBe("site");
    expect(b.name).toBe("site");
    expect(a.slot).not.toBe(b.slot);
    expect(world.anchors).toContain(a);
    expect(world.anchors).toContain(b);
    // Removing one leaves the other, which the handle names.
    world.removeAnchor(a);
    expect(world.anchors).not.toContain(a);
    expect(world.anchors).toContain(b);
    world.removeAnchor(b);
  });

  it("a second anchor for one body throws, and bodyAnchor returns the first", () => {
    const world = newWorld();
    const first = world.bodyAnchor(EARTH);
    expect(first.name).toBe(EARTH.name);
    expect(() => world.addAnchor("again", { body: EARTH })).toThrow(
      /already has an anchor/,
    );
    expect(world.bodyAnchor(EARTH)).toBe(first);
  });
});

describe("EngineOptions.maxViews", () => {
  it("defaults to 16: the 17th view throws", () => {
    const world = newWorld();
    for (let i = 0; i < 16; i++) {
      newView(world);
    }
    expect(() => newView(world)).toThrow("At most 16 views are supported.");
  });

  it("a given value is the limit, and a removed view frees its place", async () => {
    const small = await Engine.create({ limits: "adapter", maxViews: 2 });
    const world = small.createWorld();
    const a = small.addView({ target: new OffscreenTarget(8, 8), world });
    small.addView({ target: new OffscreenTarget(8, 8), world });
    expect(() =>
      small.addView({ target: new OffscreenTarget(8, 8), world }),
    ).toThrow("At most 2 views are supported.");
    small.removeView(a);
    expect(() =>
      small.addView({ target: new OffscreenTarget(8, 8), world }),
    ).not.toThrow();
    small.destroy();
  });
});
