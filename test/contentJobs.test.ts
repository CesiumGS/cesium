// A tile's content decode on the job system (CS-87): an I/O job at the
// priority its tile was requested at, which orders the apply phase; canceled
// with its tile's load when the tile is deselected or its tileset destroyed,
// wherever the job is; put in the upload queue in the engine's apply phase,
// which runs first in the loop, so content that arrives between ticks is
// uploaded in the next one. The pool's job system runs on a port that
// records what each worker was sent; replies are made up here, so no content
// is fetched or parsed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Jobs, type JobMessage } from "../packages/core/src/io/Jobs.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { SelectionView } from "../packages/core/src/streaming/Stepwise.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import type { Tileset3D } from "../packages/core/src/streaming/Tileset3D.ts";
import { request } from "../packages/core/src/streaming/tilesetLoad.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const BASE = "https://tiles.test/decode/";

/** A tileset of one content tile, `<name>.glb`, `height` m above the surface at (0°, 0°). */
function oneTile(name: string, height: number) {
  return {
    asset: { version: "1.1" },
    // Large enough that its root is refined into from 19 km away.
    geometricError: 10_000,
    root: {
      geometricError: 0,
      refine: "REPLACE",
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R + height, 0, 0, 1],
      boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] },
      content: { uri: `${name}.glb` },
    },
  };
}

/** A root with no content over two content tiles, `a.glb` and `b.glb`. */
const TWO_TILES = {
  asset: { version: "1.1" },
  geometricError: 100,
  root: {
    geometricError: 50,
    refine: "REPLACE",
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 0, 1],
    boundingVolume: { box: [0, 0, 0, 20, 0, 0, 0, 20, 0, 0, 0, 20] },
    children: ["a", "b"].map((name, i) => ({
      geometricError: 0,
      boundingVolume: {
        box: [0, i * 20 - 10, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10],
      },
      content: { uri: `${name}.glb` },
    })),
  },
};

/** One triangle with one image, as the worker would decode it. */
function decoded(image: object = new ImageBitmap()): GltfAsset {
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
    images: [image as ImageBitmap],
    draws: [{ mesh: 0, material: -1, matrix: m4.mat4() }],
    featureTables: [],
    warnings: [],
  };
}

class FakeImageBitmap {
  close = vi.fn();
  width = 1;
  height = 1;
}

let engine: Engine;
let jobs: Jobs;
let posted: Array<{ worker: number; message: JobMessage }>;
let world: World;
let view: View;
/** Tileset JSONs served by URL. */
let served: Map<string, unknown>;
/** Animation frame callbacks waiting to run. */
let frameQueue: Map<number, FrameRequestCallback>;
let frameHandle = 1;
let now = 0;

/** Puts a job system on a recording port in front of the engine's workers. */
function recordingJobs(size: number, cpuPerWorker: number): Jobs {
  posted = [];
  const recorded = new Jobs(
    { size, post: (worker, message) => posted.push({ worker, message }) },
    cpuPerWorker,
  );
  (engine.scene.workers as unknown as { jobs: Jobs }).jobs = recorded;
  return recorded;
}

const sent = () =>
  posted.filter((p) => p.message.type !== "cancel").map((p) => p.message.type);
/** The posted decode job for `name`'s content, if any. */
const decodeJob = (name: string) =>
  posted.find(
    (p) => p.message.type === "gltf" && p.message.url === `${BASE}${name}`,
  )?.message;
const decodeOf = (name: string) => decodeJob(name)!.id;
const canceled = () =>
  posted.filter((p) => p.message.type === "cancel").map((p) => p.message.id);

/** Lets the loads' continuations run (slots come back, counts go down). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The view's selection input: 1 km above (0°, 0°), looking down. */
function selection(): SelectionView {
  return {
    id: engine.scene.viewIds.get(view)!,
    position: new Float64Array([R + 1000, 0, 0]),
    direction: new Float64Array([-1, 0, 0]),
    cartographic: { longitude: 0, latitude: 0, height: 1000 },
    planes: new Float64Array(0),
    sseDenominator: 2 * Math.tan(Math.PI / 6),
    height: 1000,
  };
}

async function load(
  name: string,
  json: unknown,
  headers?: Record<string, string>,
): Promise<Tileset3D> {
  const url = `${BASE}${name}.json`;
  served.set(url, json);
  return engine.addTileset(world, url, headers ? { headers } : {});
}

/** Updates `tileset` for the view until its tile's decode job is posted. */
function requestTile(tileset: Tileset3D, name: string): number {
  for (let i = 0; i < 10 && !decodeJob(name); i++) {
    tileset.update([selection()]);
  }
  return decodeOf(name);
}

/** No view wants anything for long enough that every load is canceled. */
function deselect(tileset: Tileset3D): void {
  for (let i = 0; i < 32; i++) {
    tileset.update([]);
  }
}

/** The window's requests in flight for the test origin. */
const originInFlight = () =>
  engine.requests.stats(new URL(BASE).origin)?.inFlight ?? 0;

/** Runs `n` frames of the loop (16.7 ms each); returns how many ran. */
async function frames(n: number): Promise<number> {
  let ran = 0;
  for (let i = 0; i < n; i++) {
    now += 1000 / 60;
    const due = [...frameQueue.values()];
    frameQueue.clear();
    for (const callback of due) {
      ran++;
      callback(now);
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  return ran;
}

beforeEach(async () => {
  served = new Map();
  frameQueue = new Map();
  now = 1000;
  vi.stubGlobal("location", { href: "https://app.test/" });
  vi.stubGlobal("ImageBitmap", FakeImageBitmap);
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const json = served.get(String(input));
    return json === undefined
      ? new Response("not found", { status: 404 })
      : new Response(JSON.stringify(json), {
          headers: { "Content-Type": "application/json" },
        });
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const handle = frameHandle++;
    frameQueue.set(handle, callback);
    return handle;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
    frameQueue.delete(handle);
  });
  engine = await fakeEngine();
  // The real decode job, not the fake engine's path through `loadGltf`.
  delete (engine as { decodeContent?: unknown }).decodeContent;
  jobs = recordingJobs(2, 1);
  world = engine.createWorld();
  view = engine.addView({
    target: new OffscreenTarget(640, 360),
    world,
    observer: { exposure: { ev100: 15 } },
  });
  view.camera.lookAt(new Float64Array([R, 0, 0]), 0, -Math.PI / 2, 1000);
});
afterEach(() => {
  engine.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a tile's content decode is a job", () => {
  it("fetches as an I/O job: busy CPU slots hold none back", async () => {
    jobs.submit({ type: "busy" }).promise.catch(() => {});
    jobs.submit({ type: "busy" }).promise.catch(() => {});
    requestTile(await load("near", oneTile("near", 0)), "near.glb");
    expect(sent()).toEqual(["busy", "busy", "gltf"]);
  });

  it("carries its tileset's resource, with its headers in its scope, and the engine's texture path on the job", async () => {
    const headers = { Authorization: "Bearer fake-1" };
    const id = requestTile(
      await load("near", oneTile("near", 0), headers),
      "near.glb",
    );
    const message = posted.find((p) => p.message.id === id)!.message;
    // The resource stays on the page (WorkerPool); the worker gets its
    // own address (CS-1626).
    const resource = message.resource as {
      address: string;
      scope: { headers?: object };
    };
    expect({ ...resource.scope.headers }).toEqual(headers);
    expect(message.url).toBe(resource.address);
    expect(message.textureTarget).toBe(engine.ctx.paths.textureTranscode);
  });

  it("goes in the upload queue in the apply phase, most urgent first, and gives back its slot after", async () => {
    jobs.phased = true;
    // Requested first, farther away: 19 km above the view.
    const far = await load("far", oneTile("far", 20_000));
    const farId = requestTile(far, "far.glb");
    const near = await load("near", oneTile("near", 0));
    const nearId = requestTile(near, "near.glb");
    expect(near.root.requestPriority).toBeLessThan(far.root.requestPriority);
    const order: string[] = [];
    for (const [name, tileset] of [
      ["far", far],
      ["near", near],
    ] as const) {
      const push = tileset.state.ready.push.bind(tileset.state.ready);
      tileset.state.ready.push = (...entries) => {
        order.push(name);
        return push(...entries);
      };
    }
    jobs.reply({ id: farId, ok: true, result: decoded() });
    jobs.reply({ id: nearId, ok: true, result: decoded() });
    await settle();
    // Arrived, not yet in the queue, and still holding their slots.
    expect(order).toEqual([]);
    expect(far.root.arrivedAt).toBeGreaterThan(0);
    expect(near.state.inFlight + far.state.inFlight).toBe(2);
    expect(originInFlight()).toBe(2);
    expect(jobs.apply(Infinity)).toBe(2);
    expect(order).toEqual(["near", "far"]);
    await settle();
    expect(near.state.inFlight + far.state.inFlight).toBe(0);
    expect(originInFlight()).toBe(0);
    // When it reached the page, not when it was applied.
    expect(near.state.ready[0]!.arrivedAt).toBe(near.root.arrivedAt);
  });

  it("in a running loop, content that arrives between ticks is uploaded in the next tick, with no extra wake", async () => {
    const near = await load("near", oneTile("near", 0));
    engine.start();
    for (let i = 0; i < 60 && !decodeJob("near.glb"); i++) {
      await frames(1);
    }
    const id = decodeOf("near.glb");
    // Waiting on the network: the loop sleeps.
    await frames(60);
    expect(frameQueue.size).toBe(0);
    jobs.reply({ id, ok: true, result: decoded() });
    // The arrival wakes the loop once.
    expect(frameQueue.size).toBe(1);
    expect(near.stats.loaded).toBe(0);
    expect(await frames(1)).toBe(1);
    expect(near.stats.loaded).toBe(1);
    await settle();
    expect(near.state.inFlight).toBe(0);
    expect(originInFlight()).toBe(0);
  });
});

describe("a tile's decode is canceled with its tile's load", () => {
  const ends: Record<string, (tileset: Tileset3D) => void> = {
    deselected: (tileset) => deselect(tileset),
    "its tileset destroyed": (tileset) => engine.removeTileset(tileset),
  };

  it.each(Object.entries(ends))(
    "%s: on its worker, the worker is told to stop and the slot comes back",
    async (_name, end) => {
      const near = await load("near", oneTile("near", 0));
      const id = requestTile(near, "near.glb");
      expect(originInFlight()).toBe(1);
      end(near);
      expect(canceled()).toEqual([id]);
      await settle();
      expect(near.root.state).toBe("unloaded");
      expect(near.state.inFlight).toBe(0);
      expect(originInFlight()).toBe(0);
    },
  );

  it.each(Object.entries(ends))(
    "%s: arrived and waiting for the apply phase, its images are closed and the slot comes back",
    async (_name, end) => {
      jobs.phased = true;
      const near = await load("near", oneTile("near", 0));
      const id = requestTile(near, "near.glb");
      const image = new FakeImageBitmap();
      jobs.reply({ id, ok: true, result: decoded(image) });
      end(near);
      expect(image.close).toHaveBeenCalledOnce();
      expect(jobs.apply(Infinity)).toBe(0);
      expect(near.state.ready).toEqual([]);
      await settle();
      expect(near.root.state).toBe("unloaded");
      expect(near.state.inFlight).toBe(0);
      expect(originInFlight()).toBe(0);
    },
  );
});

describe("a view's request on a full origin cancels a caster", () => {
  it.each([
    ["still on the network: canceled", false, true],
    [
      "whose content arrived: kept, it gives its slot back when applied",
      true,
      false,
    ],
  ])("%s", async (_name, arrives, isCanceled) => {
    jobs.phased = true;
    const tileset = await load("two", TWO_TILES);
    const [a, b] = tileset.root.children as [Tile, Tile];
    request(tileset, new Map([[a, 100]]), new Map([[a, "caster" as const]]));
    const id = decodeOf("a.glb");
    expect(canceled()).toEqual([]);
    // Every other slot of the origin is taken.
    const origin = new URL(BASE).origin;
    while (engine.requests.tryAcquire(origin)) {
      // fill the window
    }
    if (arrives) {
      jobs.reply({ id, ok: true, result: decoded() });
    }
    request(tileset, new Map([[b, 50]]), new Map([[b, "view" as const]]));
    // An arrived job is discarded, not told to stop: read the load itself.
    expect(tileset.stats.canceled).toBe(isCanceled ? 1 : 0);
    expect(tileset.state.loading.get(a)?.signal.aborted).toBe(isCanceled);
  });
});
