// A destroyed tileset leaves the engine's `tilesets`, so removing its
// anchor afterwards doesn't break later ticks (CS-1485). The fake engine of
// test/fakeGpu.ts; a stubbed `fetch` serves tileset.json and
// `engine.loadGltf` answers with one triangle.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { type View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { updateTilesets } from "../packages/core/src/scene/tileSelection.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const URL_ = "https://tiles.test/destroy/tileset.json";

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

afterEach(() => {
  for (const view of views.splice(0)) {
    engine.removeView(view);
  }
  for (const world of worlds.splice(0)) {
    engine.removeWorld(world);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  vi.spyOn(engine, "loadGltf").mockImplementation(async () => triangle());
  vi.stubGlobal("fetch", async (input: string | URL) =>
    String(input) === URL_
      ? new Response(JSON.stringify(TILESET), {
          headers: { "Content-Type": "application/json" },
        })
      : new Response("not found", { status: 404 }),
  );
  const world = engine.createWorld();
  worlds.push(world);
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  views.push(view);
  // One engine tick, as the frame loop runs it.
  const tick = () => (engine as unknown as { tick(): void }).tick();
  return { world, view, tick };
}

describe("a destroyed tileset and a removed anchor (CS-1485)", () => {
  it("destroy alone takes the tileset out of Engine.tilesets", async () => {
    const { world } = setup();
    const tileset = await engine.addTileset(world, URL_);
    expect(engine.tilesets).toContain(tileset);
    tileset.destroy();
    expect(engine.tilesets).not.toContain(tileset);
    expect(tileset.isDestroyed()).toBe(true);
  });

  it("removeTileset still removes and destroys, once", async () => {
    const { world } = setup();
    const tileset = await engine.addTileset(world, URL_);
    engine.removeTileset(tileset);
    expect(engine.tilesets).not.toContain(tileset);
    expect(tileset.isDestroyed()).toBe(true);
  });

  it("destroy, remove the anchor, tick: the tick doesn't throw and no error is reported", async () => {
    const { world, tick } = setup();
    const site = world.addAnchor("site");
    const tileset = await engine.addTileset(world, URL_, { anchor: site });
    const before = engine.errors.length;
    tileset.destroy();
    world.removeAnchor(site);
    expect(() => tick()).not.toThrow();
    expect(engine.errors.length).toBe(before);
  });

  it("an anchor can't be removed while its tileset is registered, so no tick meets one without its anchor", async () => {
    const { world, tick } = setup();
    const site = world.addAnchor("site");
    const tileset = await engine.addTileset(world, URL_, { anchor: site });
    expect(() => world.removeAnchor(site)).toThrow(/still hang under site/);
    expect(() => tick()).not.toThrow();
    engine.removeTileset(tileset);
    world.removeAnchor(site);
    expect(() => tick()).not.toThrow();
  });

  it("destroy then removeTileset, removeTileset then destroy, and destroy twice are all safe", async () => {
    const { world, tick } = setup();
    const a = await engine.addTileset(world, URL_);
    a.destroy();
    expect(() => engine.removeTileset(a)).not.toThrow();
    const b = await engine.addTileset(world, URL_);
    engine.removeTileset(b);
    expect(() => b.destroy()).not.toThrow();
    const c = await engine.addTileset(world, URL_);
    c.destroy();
    expect(() => c.destroy()).not.toThrow();
    for (const t of [a, b, c]) {
      expect(engine.tilesets).not.toContain(t);
      expect(t.isDestroyed()).toBe(true);
    }
    expect(() => tick()).not.toThrow();
  });

  it("the selection loop survives a tileset destroyed from inside it", async () => {
    const { world } = setup();
    const a = await engine.addTileset(world, URL_);
    const b = await engine.addTileset(world, URL_);
    const seen: unknown[] = [];
    const due = (t: unknown) => {
      seen.push(t);
      (t === a ? b : a).destroy();
      return false;
    };
    expect(() =>
      updateTilesets(
        engine as Parameters<typeof updateTilesets>[0],
        due as never,
      ),
    ).not.toThrow();
    // The destroyed one is skipped: only the first one reached was asked.
    expect(seen.length).toBe(1);
    engine.removeTileset(a);
    engine.removeTileset(b);
  });
});
