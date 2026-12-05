// Every public asynchronous call settles (CS-1469; the contract is stated
// once in `Engine`'s documentation): fault injection across workers, GPU
// readbacks and loads, each call checked to settle within a stated bound
// (test/settleHarness.ts). Picks have their own matrix in
// test/pickSettles.test.ts; `pipelinesReady` and `whenReady` in
// test/engineCreateLater.test.ts and test/whenReady.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  WATCHDOG_PING_MS,
  WORKER_HANG_MS,
} from "../packages/core/src/io/workerWatchdog.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { PendingOperations } from "../packages/core/src/scene/pendingOperations.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  fakeEngine,
  heldDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";
import {
  FaultWorker,
  expectAborted,
  expectSettled,
  faultReadbacks,
  flush,
  watch,
  type ReadbackFault,
  type WorkerFault,
} from "./settleHarness.ts";

const R = 6_378_137;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FaultWorker.made = [];
});

describe("the registry of pending operations", () => {
  it("settles each operation once, by value or by error, and a closed registry rejects what it opens after", async () => {
    const ops = new PendingOperations<string>();
    const a = ops.open();
    const b = ops.open();
    const c = ops.open();
    const watched = [
      watch("a", a.promise),
      watch("b", b.promise),
      watch("c", c.promise),
    ];
    expect(ops.settle(a.id, "one")).toBe(true);
    expect(ops.fail(a.id, new Error("late"))).toBe(false);
    expect(ops.fail(b.id, new Error("failed"))).toBe(true);
    expect(ops.settle(b.id, "late")).toBe(false);
    expect(ops.close(() => new DOMException("ended", "AbortError"))).toBe(1);
    const after = watch("after", ops.open().promise);
    await expectSettled([...watched, after]);
    expect(watched.map((w) => w.outcome)).toEqual([
      "resolved",
      "rejected",
      "rejected",
    ]);
    expect(watched[0]!.value).toBe("one");
    expectAborted(watched[2]!, /ended/);
    expectAborted(after, /ended/);
    expect(ops.size).toBe(0);
    expect(ops.isClosed).toBe(true);
  });
});

describe("workers: every request settles", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => {
    pool?.destroy();
    pool = undefined;
  });

  /** A one-worker pool whose workers fail as `fault` says, its watchdog on Vitest's fake clock. */
  function poolOf(fault: WorkerFault): WorkerPool {
    vi.useFakeTimers();
    pool = new WorkerPool(1, FaultWorker.start(fault), {
      now: () => Date.now(),
    });
    return pool;
  }

  it.each([
    ["fails-to-start", /script didn't load/],
    ["dies-mid-request", /failed: Uncaught RangeError/],
    ["unreadable-reply", /couldn't be read/],
  ] as const)(
    "a worker that %s fails its request at once, without waiting for the watchdog, and the next request starts a fresh worker",
    async (fault, message) => {
      const workers = poolOf(fault);
      const request = watch(
        "request",
        workers.request("gltf", { url: "https://x.test/a.glb" }),
      );
      // No fake time passes: the worker's own event ends it.
      await expectSettled([request]);
      expect(request.outcome).toBe("rejected");
      expect(String((request.error as Error).message)).toMatch(message);
      expect(FaultWorker.made[0]!.terminated).toBe(true);
      const next = watch(
        "next request",
        workers.request("gltf", { url: "https://x.test/b.glb" }),
      );
      await expectSettled([next]);
      expect(FaultWorker.made).toHaveLength(2);
      expect(next.outcome).toBe("rejected");
    },
  );

  it("the watchdog doesn't fail a job a second time after its worker's error ended it", async () => {
    const workers = poolOf("dies-mid-request");
    const request = watch("request", workers.request("gltf", {}));
    await expectSettled([request]);
    const message = String((request.error as Error).message);
    expect(message).toMatch(/failed: Uncaught RangeError/);
    // Well past the hang limit: nothing is left for the watchdog to end.
    await vi.advanceTimersByTimeAsync(2 * WORKER_HANG_MS);
    expect(request.outcome).toBe("rejected");
    expect(String((request.error as Error).message)).toBe(message);
    expect(FaultWorker.made).toHaveLength(1);
  });

  it("a worker that stops answering fails its request within WORKER_HANG_MS and a ping", async () => {
    const workers = poolOf("silent");
    const request = watch("request", workers.request("gltf", {}));
    await vi.advanceTimersByTimeAsync(WORKER_HANG_MS - WATCHDOG_PING_MS);
    expect(request.settled).toBe(false);
    await expectSettled([request], () =>
      vi.advanceTimersByTimeAsync(2 * WATCHDOG_PING_MS),
    );
    expect(String((request.error as Error).message)).toMatch(/WorkerHangError/);
  });

  it("a worker that answers resolves its request (the control)", async () => {
    const workers = poolOf("answers");
    const request = watch("request", workers.request("gltf", { url: "u" }));
    await expectSettled([request]);
    expect(request.value).toEqual({ url: "u" });
  });

  it("the pool destroyed with requests in flight rejects them with an AbortError, and a request after it at once, starting no worker", async () => {
    const workers = poolOf("silent");
    const running = watch("running", workers.request("gltf", {}));
    const queued = watch(
      "queued",
      workers.submit({ type: "gltf", payload: {} }).promise,
    );
    workers.destroy();
    const after = watch("after destroy", workers.request("gltf", {}));
    await expectSettled([running, queued, after]);
    expectAborted(running);
    expectAborted(queued);
    expectAborted(after);
    expect(FaultWorker.made).toHaveLength(1);
    pool = undefined;
  });

  it("a job submitted to destroyed `Jobs` is canceled, never posted", async () => {
    const posted: unknown[] = [];
    const jobs = new Jobs({ size: 1, post: (_w, m) => posted.push(m) });
    jobs.destroy();
    const job = jobs.submit({ type: "x", payload: {} });
    const slice = jobs.slice({ type: "y", step: () => ({ done: true }) });
    const watched = [watch("job", job.promise), watch("slice", slice.promise)];
    await expectSettled(watched);
    expectAborted(watched[0]!);
    expectAborted(watched[1]!);
    expect(posted).toEqual([]);
  });
});

/** A fake engine with one world and one 64 by 48 view (test/fakeGpu.ts). */
async function engineWithView(): Promise<{
  engine: Engine;
  world: World;
  view: View;
}> {
  const engine = await fakeEngine();
  const world = engine.createWorld({ maxDraws: 16 });
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  view.camera.position.set([R + 1000, 0, 0]);
  view.camera.direction.set([-1, 0, 0]);
  view.camera.orient(Float64Array.of(0, 0, 1));
  view.camera.version++;
  return { engine, world, view };
}

/** One tick of the engine's loop, as the running loop calls it. */
const tick = (engine: Engine) => (engine as unknown as { tick(): void }).tick();

describe("readbacks: View.readHdr settles", () => {
  let engine: Engine;
  let view: View;
  beforeEach(async () => {
    ({ engine, view } = await engineWithView());
    engine.renderFrame();
  });
  afterEach(() => engine.destroy());

  it("resolves with the view's image within one render (the control)", async () => {
    const read = watch("readHdr", view.readHdr());
    const glare = watch(
      "readHdr after glare",
      view.readHdr({ after: "glare" }),
    );
    await expectSettled([read, glare], () => engine.renderFrame());
    expect(read.value).toMatchObject({ width: 64, height: 48 });
    expect(glare.value).toMatchObject({ width: 64, height: 48 });
  });

  it.each([
    "map-aborted",
    "map-rejects",
    "map-throws",
    "read-throws",
  ] as ReadbackFault[])(
    "rejects within one render when its readback fails (%s), naming the failure",
    async (fault) => {
      faultReadbacks(
        engine.ctx.device,
        (label) => label === "view.hdr.readback",
        fault,
      );
      const reads = [
        watch("readHdr", view.readHdr()),
        watch("second readHdr", view.readHdr()),
      ];
      await expectSettled(reads, () => engine.renderFrame());
      for (const read of reads) {
        expect(read.outcome).toBe("rejected");
        expect(String((read.error as Error).message)).toMatch(
          /readHdr: its readback failed/,
        );
      }
    },
  );

  it("renders for a read while the on-demand loop is idle, within one tick", async () => {
    const internals = engine as unknown as { needsTicks(): boolean };
    for (let i = 0; i < 4; i++) {
      tick(engine);
    }
    expect(internals.needsTicks()).toBe(false);
    const read = watch("readHdr", view.readHdr());
    expect(internals.needsTicks()).toBe(true);
    await expectSettled([read], () => tick(engine));
    expect(read.outcome).toBe("resolved");
    expect(internals.needsTicks()).toBe(false);
  });

  it("rejects with an AbortError when its view is removed first, and at once on a removed view", async () => {
    const read = watch("readHdr", view.readHdr());
    engine.removeView(view);
    const after = watch("readHdr after removal", view.readHdr());
    await expectSettled([read, after]);
    expectAborted(read, /the view was removed/);
    expectAborted(after, /the view was removed/);
  });

  it("rejects with an AbortError when the engine is destroyed first, and at once after", async () => {
    const read = watch("readHdr", view.readHdr({ after: "glare" }));
    engine.destroy();
    const after = watch("readHdr after destroy", view.readHdr());
    await expectSettled([read, after]);
    expectAborted(read, /the engine was destroyed/);
    expectAborted(after, /the engine was destroyed/);
  });

  it("OffscreenTarget.read rejects when its readback fails", async () => {
    faultReadbacks(engine.ctx.device, () => true, "map-aborted");
    const read = watch(
      "OffscreenTarget.read",
      (view.target as OffscreenTarget).read(),
    );
    await expectSettled([read]);
    expect(read.outcome).toBe("rejected");
  });
});

describe("a lost device", () => {
  it("rejects Engine.create when it is lost while the startup pipelines compile, naming the loss", async () => {
    installGpuGlobals();
    const held = heldDevice();
    installFakeNavigator(held.device);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const create = watch(
      "Engine.create",
      Engine.create({
        limits: "adapter",
        // The fake navigator hands out the same device again: no recovery.
        recoverFromLoss: false,
      }),
    );
    await flush();
    expect(held.held().length).toBeGreaterThan(0);
    expect(create.settled).toBe(false);
    // The compiles stay held, as a browser that never answers them would.
    await expectSettled([create], () => held.lose("a test's loss"));
    expect(create.outcome).toBe("rejected");
    expect(String((create.error as Error).message)).toMatch(
      /device was lost while the engine started \(a test's loss\)/,
    );
  });
});

/** One triangle, as `loadGltf` gives it. */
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

const TILESET_URL = "https://tiles.test/settles/tileset.json";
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

/** `fetch` serving the tileset's JSON, and nothing else. */
function serveTileset(): void {
  vi.stubGlobal("fetch", async (input: string | URL) =>
    String(input) === TILESET_URL
      ? new Response(JSON.stringify(TILESET), {
          headers: { "Content-Type": "application/json" },
        })
      : new Response("not found", { status: 404 }),
  );
}

/** A ray straight down onto the tileset's box, from 100 m above it. */
const DOWN = {
  origin: Float64Array.of(R + 100, 0, 0),
  direction: Float64Array.of(-1, 0, 0),
  maxDistance: 200,
};

describe("teardown during a load settles every call", () => {
  it("Engine.loadModel on workers that never answer rejects with an AbortError when the engine is destroyed", async () => {
    vi.stubGlobal("Worker", FaultWorker.as("silent"));
    const { engine, world } = await engineWithView();
    const load = watch(
      "loadModel",
      engine.loadModel(world, "https://x.test/model.glb"),
    );
    await flush();
    expect(load.settled).toBe(false);
    await expectSettled([load], () => engine.destroy());
    expectAborted(load);
  });

  it("Engine.loadModel rejects at once when the content workers fail to start", async () => {
    vi.stubGlobal("Worker", FaultWorker.as("fails-to-start"));
    const { engine, world } = await engineWithView();
    const load = watch(
      "loadModel",
      engine.loadModel(world, "https://x.test/model.glb"),
    );
    await expectSettled([load]);
    expect(load.outcome).toBe("rejected");
    expect(String((load.error as Error).message)).toMatch(
      /content worker failed/,
    );
    engine.destroy();
  });

  it("a tileset's ray query (and so sampleHeightMostDetailed) rejects with an AbortError when the tileset is destroyed while its tiles load", async () => {
    const { engine, world } = await engineWithView();
    serveTileset();
    // Its tile's content never arrives.
    vi.spyOn(engine, "loadGltf").mockImplementation(
      () => new Promise<GltfAsset>(() => {}),
    );
    const tileset = await engine.addTileset(world, TILESET_URL);
    const query = watch("queryRays", tileset.queryRays([DOWN]));
    for (let i = 0; i < 3; i++) {
      tick(engine);
      await flush();
    }
    expect(query.settled).toBe(false);
    tileset.destroy();
    const after = watch("queryRays after destroy", tileset.queryRays([DOWN]));
    await expectSettled([query, after]);
    expectAborted(query, /the tileset was destroyed/);
    expectAborted(after, /the tileset was destroyed/);
    engine.destroy();
  });

  it("sampleHeightMostDetailed rejects with an AbortError when the engine is destroyed while its tiles load", async () => {
    const { engine, world } = await engineWithView();
    serveTileset();
    vi.spyOn(engine, "loadGltf").mockImplementation(
      () => new Promise<GltfAsset>(() => {}),
    );
    const tileset = await engine.addTileset(world, TILESET_URL);
    tick(engine);
    const heights = watch(
      "sampleHeightMostDetailed",
      engine.sampleHeightMostDetailed(world, [{ longitude: 0, latitude: 0 }], {
        tilesets: [tileset],
      }),
    );
    for (let i = 0; i < 3; i++) {
      tick(engine);
      await flush();
    }
    expect(heights.settled).toBe(false);
    await expectSettled([heights], () => engine.destroy());
    expectAborted(heights, /the engine was destroyed/);
  });

  it("the tileset's query resolves once its tiles load (the control)", async () => {
    const { engine, world } = await engineWithView();
    serveTileset();
    vi.spyOn(engine, "loadGltf").mockImplementation(async () => triangle());
    const tileset = await engine.addTileset(world, TILESET_URL);
    const query = watch("queryRays", tileset.queryRays([DOWN]));
    await expectSettled([query], async () => {
      for (let i = 0; i < 6 && !query.settled; i++) {
        tick(engine);
        await flush();
      }
    });
    expect(query.outcome).toBe("resolved");
    engine.destroy();
  });

  it("a clamp's whenSettled rejects with an AbortError when the engine is destroyed first, and when the clamp is removed", async () => {
    const { engine, world } = await engineWithView();
    const earth = world.bodyAnchor(EARTH);
    const clampOf = () =>
      engine.clamping.add(world, world.addTransform(m4.mat4(), earth), {
        longitude: 0,
        latitude: 0,
        height: 0,
        heightReference: "clampToGround",
      });
    const removed = clampOf();
    const waitRemoved = watch("whenSettled, removed", removed.whenSettled());
    removed.remove();
    const afterRemoval = watch(
      "whenSettled after removal",
      removed.whenSettled(),
    );
    const clamp = clampOf();
    const wait = watch("whenSettled", clamp.whenSettled());
    await flush();
    expect(wait.settled).toBe(false);
    engine.destroy();
    const after = watch("whenSettled after destroy", clamp.whenSettled());
    await expectSettled([waitRemoved, afterRemoval, wait, after]);
    expectAborted(waitRemoved, /the clamp was removed/);
    expectAborted(afterRemoval, /the clamp was removed/);
    expectAborted(wait, /the engine was destroyed/);
    expectAborted(after, /the engine was destroyed/);
  });
});
