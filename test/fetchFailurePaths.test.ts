// Failures as data on their way to the tile (CS-145): the page's bridge for a
// worker's requests (workerFetch.ts) carries a timeout as a `FetchError` and
// not as a cancel; a job's reply carries its `FetchFailure` (Jobs.ts); and a
// tile whose content timed out fails, while a canceled one goes back to
// "unloaded" (tilesetLoad.ts, `isCancel`).
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// The decoders' wasm modules don't load in Node, and no test here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));

import { Jobs, type JobMessage } from "../packages/core/src/io/Jobs.ts";
import {
  FetchError,
  failedReply,
  isCancel,
} from "../packages/core/src/io/fetchFailure.ts";
import { loadSkyPack } from "../packages/core/src/atmosphere/skyPack.ts";
import { HttpDataProvider } from "../packages/core/src/io/dataResources.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import {
  settleWorkerFetch,
  workerFetch,
  WorkerFetchServer,
  type WorkerFetchReply,
} from "../packages/core/src/io/workerFetch.ts";
import type { NetPolicy } from "../packages/core/src/io/fetchBytes.ts";
import { parseGltf } from "../packages/core/src/io/gltfParse.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { FakeClock, FaultNetwork } from "./faultNetwork.ts";
import {
  contentThroughLoadGltf,
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

const POLICY: NetPolicy = {
  ttfbMs: 1000,
  stallMs: 500,
  hardCapMs: 8000,
};

const SECRET_URL = "https://tiles.test/secret-path/t.terrain?key=SECRET-KEY";

describe("the worker bridge", () => {
  let clock: FakeClock;
  let net: FaultNetwork;
  let previous: FetchProvider;
  let toPage: unknown[];
  let toWorker: unknown[];

  beforeEach(() => {
    clock = new FakeClock();
    net = new FaultNetwork(clock, 3);
    previous = FetchProvider.default;
    FetchProvider.default = new FetchProvider({ transport: net.transport });
    toPage = [];
    toWorker = [];
    // The worker's postMessage goes to the page's server; its replies come
    // back, cloned as a real message would be.
    const server = new WorkerFetchServer(
      {
        postMessage: (reply: WorkerFetchReply) => {
          const copy = structuredClone(reply);
          toWorker.push(copy);
          settleWorkerFetch(copy);
        },
      },
      undefined,
      () => POLICY,
    );
    vi.stubGlobal("postMessage", (message: unknown) => {
      toPage.push(structuredClone(message));
      server.serve(message as never);
    });
  });

  afterEach(() => {
    FetchProvider.default = previous;
    vi.unstubAllGlobals();
    clock.restore();
  });

  function request(signal?: AbortSignal) {
    const state: { done: boolean; value?: Response; error?: unknown } = {
      done: false,
    };
    workerFetch(SECRET_URL, {
      kind: "terrain",
      ...(signal ? { signal } : {}),
    }).then(
      (value) => Object.assign(state, { done: true, value }),
      (error: unknown) => Object.assign(state, { done: true, error }),
    );
    return state;
  }

  it("times a stalled request out on the page, and the worker sees a FetchError", async () => {
    net.rule("secret-path", { stall: "ttfb" });
    const state = request();
    await clock.advance(999);
    expect(state.done).toBe(false);
    await clock.advance(1);
    expect(state.error).toBeInstanceOf(FetchError);
    expect(isCancel(state.error)).toBe(false);
    expect((state.error as FetchError).failure).toEqual({
      kind: "timeout",
      phase: "ttfb",
    });
    expect((state.error as FetchError).name).toBe("TimeoutError");
  });

  it("keeps a cancel a cancel", async () => {
    net.rule("secret-path", { stall: "ttfb" });
    const controller = new AbortController();
    const state = request(controller.signal);
    await clock.advance(100);
    controller.abort();
    await clock.advance(0);
    expect(isCancel(state.error)).toBe(true);
  });

  it("passes a status outside 2xx with its Retry-After", async () => {
    net.rule("secret-path", { status: 503, headers: { "Retry-After": "4" } });
    const state = request();
    await clock.advance(10);
    expect(state.value!.status).toBe(503);
    expect(state.value!.headers.get("Retry-After")).toBe("4");
  });

  it.each([204, 205])("settles a %i with no body", async (status) => {
    net.rule("secret-path", { status });
    const state = request();
    await clock.advance(10);
    expect(state.error).toBeUndefined();
    expect(state.value!.status).toBe(status);
    expect(state.value!.body).toBeNull();
  });

  it("hands a bridge timeout to the job's reply with its phase", async () => {
    net.rule("secret-path", { stall: "ttfb" });
    const state = request();
    await clock.advance(POLICY.ttfbMs);
    const reply = failedReply(9, state.error);
    expect(reply.failure).toEqual({ kind: "timeout", phase: "ttfb" });
    const posted: JobMessage[] = [];
    const jobs = new Jobs(
      { size: 1, post: (_, message) => posted.push(message) },
      1,
    );
    const job = jobs.submit({ type: "terrain", io: true });
    jobs.reply({ ...reply, id: posted[0]!.id });
    const error = (await job.promise.catch((e: unknown) => e)) as FetchError;
    expect(error.failure).toEqual({ kind: "timeout", phase: "ttfb" });
    expect(isCancel(error)).toBe(false);
  });

  it("carries no URL and no key in any message", async () => {
    net.rule("secret-path", [
      { stall: "ttfb" },
      { drop: "mid-body", size: 400, bodyMs: 40 },
    ]);
    request();
    await clock.advance(1000);
    request();
    await clock.advance(100);
    expect(toWorker).toHaveLength(2);
    const text = JSON.stringify(toWorker);
    expect(text).not.toContain("tiles.test");
    expect(text).not.toContain("SECRET-KEY");
    expect(toWorker[1]).toMatchObject({ failure: { kind: "network" } });
  });
});

describe("a job's failure", () => {
  function setup() {
    const posted: JobMessage[] = [];
    const jobs = new Jobs(
      { size: 1, post: (_, message) => posted.push(message) },
      1,
    );
    return { jobs, posted };
  }

  it("rejects with a FetchError holding the worker's failure", async () => {
    const { jobs, posted } = setup();
    const job = jobs.submit({ type: "terrain", io: true });
    jobs.reply({
      id: posted[0]!.id,
      ok: false,
      error: "terrain tile: 503",
      failure: { kind: "http", status: 503, retryAfterMs: 4000 },
    });
    const error = await job.promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).failure).toEqual({
      kind: "http",
      status: 503,
      retryAfterMs: 4000,
    });
    expect((error as Error).message).toBe("terrain tile: 503");
  });

  it("drops a failure's unknown fields", async () => {
    const { jobs, posted } = setup();
    const job = jobs.submit({ type: "gltf", io: true });
    jobs.reply({
      id: posted[0]!.id,
      ok: false,
      error: "timed out",
      failure: {
        kind: "timeout",
        phase: "stall",
        url: "https://tiles.test/?key=1",
      } as never,
    });
    const error = (await job.promise.catch((e: unknown) => e)) as FetchError;
    expect(error.failure).toEqual({ kind: "timeout", phase: "stall" });
    expect(isCancel(error)).toBe(false);
  });

  it("stays a plain Error without one", async () => {
    const { jobs, posted } = setup();
    const job = jobs.submit({ type: "t" });
    jobs.reply({ id: posted[0]!.id, ok: false, error: "bad" });
    const error = await job.promise.catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(FetchError);
    expect((error as Error).message).toBe("bad");
  });
});

describe("a sky pack's request failure", () => {
  /** A sky pack's provider whose request is `request` (CS-808). */
  const provider = (request: () => Promise<Response>) =>
    new HttpDataProvider("https://sky.test/pack/", { request });

  it("keeps a timeout's phase through the loader's own error", async () => {
    const timeout = new FetchError(
      { kind: "timeout", phase: "stall" },
      "the body stopped for 10 s (stall)",
    );
    const error = await loadSkyPack(
      provider(async () => {
        throw timeout;
      }),
    ).catch((e: unknown) => e);
    expect((error as Error).name).toBe("SkyPackError");
    expect(failedReply(1, error).failure).toEqual({
      kind: "timeout",
      phase: "stall",
    });
  });

  it("keeps a status as http", async () => {
    const error = await loadSkyPack(
      provider(async () => new Response(null, { status: 503 })),
    ).catch((e: unknown) => e);
    expect(failedReply(1, error).failure).toEqual({
      kind: "http",
      status: 503,
    });
  });

  it("keeps no other error, whose message may name the URL", async () => {
    const error = await loadSkyPack(
      provider(async () => {
        throw new TypeError("failed to fetch https://sky.test/?key=SECRET-KEY");
      }),
    ).catch((e: unknown) => e);
    expect((error as Error).cause).toBeUndefined();
    expect((error as Error).message).not.toContain("SECRET");
    expect(failedReply(1, error).failure).toEqual({ kind: "decode" });
  });
});

describe("a glTF's sub-resource", () => {
  let previous: FetchProvider;
  beforeEach(() => {
    previous = FetchProvider.default;
  });
  afterEach(() => {
    FetchProvider.default = previous;
  });

  it("that answers 404 fails the load as http, naming no URL", async () => {
    const realFetch = globalThis.fetch;
    FetchProvider.default = new FetchProvider({
      transport: (url, init) =>
        url.startsWith("data:")
          ? realFetch(url, init)
          : Promise.resolve(new Response("gone", { status: 404 })),
    });
    const gltf = {
      asset: { version: "2.0" },
      buffers: [
        { uri: "https://tiles.test/b.bin?key=SECRET-KEY", byteLength: 4 },
      ],
    };
    const error = await parseGltf(
      `data:model/gltf+json,${encodeURIComponent(JSON.stringify(gltf))}`,
      "rgba8",
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).failure).toEqual({
      kind: "http",
      status: 404,
    });
    expect((error as Error).message).toBe("glTF resource request failed (404)");
  });
});

describe("a tile's content that times out fails; a canceled one is unloaded", () => {
  const X = 6378137;
  let engine: Engine;
  let world: World;

  beforeAll(async () => {
    installGpuGlobals();
    installFakeNavigator(fakeDevice({}));
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    engine = contentThroughLoadGltf(await Engine.create({ limits: "adapter" }));
    world = engine.createWorld();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each<[string, () => Error, number]>([
    [
      "a timeout fails the tile",
      () =>
        new FetchError(
          { kind: "timeout", phase: "ttfb" },
          "no response within 15 s (time to first byte)",
        ),
      1,
    ],
    [
      "a cancel leaves it unloaded",
      () => new DOMException("Aborted", "AbortError"),
      0,
    ],
  ])("%s", async (_name, error, undrawn) => {
    const load = vi.spyOn(engine, "loadGltf").mockRejectedValue(error());
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          JSON.stringify({
            asset: { version: "1.0" },
            geometricError: 100,
            root: {
              geometricError: 0,
              refine: "REPLACE",
              transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, X, 0, 0, 1],
              boundingVolume: {
                box: [0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200],
              },
              content: { uri: "tile.glb" },
            },
          }),
        ),
    );
    const view = engine.addView({
      target: new OffscreenTarget(640, 360),
      world,
      observer: { exposure: { ev100: 15 } },
    });
    view.camera.lookAt(new Float64Array([X, 0, 0]), 0, -Math.PI / 2, 300);
    const tileset = await engine.addTileset(
      world,
      "https://tiles.test/c/tileset.json",
    );
    try {
      for (let i = 0; i < 20 && load.mock.calls.length < 2; i++) {
        engine.renderFrame();
        await new Promise((resolve) => setImmediate(resolve));
      }
      engine.renderFrame();
      expect(tileset.stats.undrawn).toBe(undrawn);
      if (undrawn > 0) {
        // Failed for the session (CS-147 adds retries): asked for once.
        expect(load).toHaveBeenCalledTimes(1);
        expect([...tileset.undrawnReasons.keys()].join()).toContain(
          "content failed",
        );
      } else {
        // Unloaded, so the next selection asks again.
        expect(load.mock.calls.length).toBeGreaterThan(1);
      }
    } finally {
      engine.removeTileset(tileset);
      engine.removeView(view);
    }
  });
});
