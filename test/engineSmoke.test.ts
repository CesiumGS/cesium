// A smoke test of the engine's main path end to end, on the fake GPU
// (CS-1480): an engine starts, a view's world loads a one-tile tileset, the
// loop ticks and draws it, and a pick resolves. It reaches most of core, so
// a commit's affected-tests gate runs it for most engine changes.
//
// requestAnimationFrame is a queue this file flushes by hand, one 60 Hz
// tick at a time, on a stubbed clock; the network is a stubbed fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const URL_ = "https://tiles.test/smoke/tileset.json";

/** One triangle, one draw, the default material. */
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

/** A one-tile tileset at the equator and prime meridian. */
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

describe("the engine's main path, on the fake GPU", () => {
  let engine: Engine;
  let now = 0;
  let queue = new Map<number, FrameRequestCallback>();
  let nextHandle = 1;

  beforeEach(async () => {
    now = 1000;
    queue = new Map();
    nextHandle = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      queue.set(nextHandle, cb);
      return nextHandle++;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      queue.delete(handle);
    });
    vi.stubGlobal("fetch", async (input: string | URL) =>
      String(input) === URL_
        ? Response.json(TILESET)
        : new Response("not found", { status: 404 }),
    );
    engine = await fakeEngine();
    vi.spyOn(engine, "loadGltf").mockResolvedValue(triangle());
  });
  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Runs `n` ticks of the loop, letting loads and readbacks resolve between them. */
  async function ticks(n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        cb(now);
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it("starts, loads a tileset, ticks, draws and picks", async () => {
    const view = engine.addView({
      target: new OffscreenTarget(640, 360),
      world: engine.createWorld(),
    });
    view.camera.lookAt(v3.vec3(R, 0, 0), 0, -Math.PI / 2, 100);
    engine.start();
    await ticks(30);
    const before = engine.stats.triangles;
    const tileset = await engine.addTileset(view.world!, URL_);
    await ticks(120);
    expect(tileset.stats.loaded).toBe(1);
    expect(engine.stats.framesRendered).toBeGreaterThan(0);
    // The tile's one triangle is in the latest rendered tick's draws.
    expect(engine.stats.triangles - before).toBe(1);

    let picked = false;
    const pick = view.pick(320, 180).then((hit) => {
      picked = true;
      return hit;
    });
    await ticks(60);
    expect(picked).toBe(true);
    // The fake GPU reads back zeros, so this checks that a pick resolves,
    // not what it hits.
    const hit = await pick;
    expect(hit === undefined || typeof hit === "object").toBe(true);
  });
});
