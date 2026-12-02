// What a destroy does to every readiness promise (CS-1723): the engine's
// `pipelinesReady` and `whenReady(view)`, and a shader swap waiting for its
// pipelines. Each settles (never stays pending) with the same rule: a
// rejection with an `AbortError` `DOMException`, which a host tells from a
// failure by its name; a promise that settled before keeps its outcome; and
// nothing the wait registered outlives the destroy. On a fake device whose
// pipeline compiles are held (`heldDevice`), the loop stopped so no tick
// runs by itself. Node only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import {
  heldDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
  type HeldDevice,
} from "./fakeGpu.ts";

let made: Engine[] = [];
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
process.on("unhandledRejection", onUnhandled);
afterEach(() => {
  for (const engine of made) {
    engine.destroy();
  }
  made = [];
  unhandled = [];
  vi.restoreAllMocks();
});

/** Lets every promise chain that can move, move: the fake device answers at once. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** The labels of the later round's pipelines (RenderContext.ts `LATER_SURFACE_KEYS`). */
const later = (label: string): boolean =>
  /^(opaque\.(lines|points|instanced|patch)|translucent\.(list|moments|color)|(depth|shadow|height|prepass|pick)\.patch)/.test(
    label,
  );

/**
 * An engine whose later round is held, the loop stopped. `start`: whether
 * the round starts now (the fake's workers never answer, so it would wait
 * for its bound).
 */
async function create(held: HeldDevice, start = true): Promise<Engine> {
  installGpuGlobals();
  installFakeNavigator(held.device, personas["m2-chrome"]);
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create({ warnings: false });
  engine.stop();
  made.push(engine);
  if (start) {
    engine.ctx.pipelines.startLater();
  }
  return engine;
}

/** How a promise settled, once the queue drains. */
function track(promise: Promise<void>) {
  const state: { settled?: "resolved" | "rejected"; error?: unknown } = {};
  promise.then(
    () => (state.settled = "resolved"),
    (error: unknown) => {
      state.settled = "rejected";
      state.error = error;
    },
  );
  return state;
}

/** The rejection a destroy gives: what a host tests by name. */
function expectAbort(error: unknown): void {
  expect(error).toBeInstanceOf(DOMException);
  expect((error as DOMException).name).toBe("AbortError");
}

/** Edges: a line mesh, drawn with `opaqueLines` (a later pipeline). */
const edges: MeshData = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]),
  indices: new Uint32Array([0, 1, 1, 2]),
  topology: "line-list",
};

/** A world with one line draw, which waits for a later pipeline, and a view on it. */
function lineView(engine: Engine) {
  const world = engine.createWorld({
    maxDraws: 4,
    vertexBytes: 1 << 16,
    indexBytes: 1 << 16,
  });
  world.addDraw({ mesh: world.addMesh(edges), origin: new Float64Array(3) });
  const view = engine.addView({
    target: new OffscreenTarget(8, 8),
    world,
  });
  return { world, view };
}

/** The listeners the loop calls after each tick (private: the count is what is checked). */
const tickListeners = (engine: Engine): number =>
  (engine as unknown as { afterTickListeners: unknown[] }).afterTickListeners
    .length;

describe("a destroy while the later round has not started", () => {
  it("rejects pipelinesReady with an AbortError, starts nothing, and leaves nothing unhandled", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    // Made, and the round armed but not started: the workers haven't answered.
    const engine = await create(held, false);
    const ready = engine.pipelinesReady;
    const state = track(ready);
    await settle();
    expect(state.settled).toBeUndefined();
    expect(held.held()).toEqual([]);
    engine.destroy();
    await expect(ready).rejects.toSatisfy((error: unknown) => {
      expectAbort(error);
      return true;
    });
    // Asked for after the destroy: the same rejection, and no compile starts.
    engine.ctx.pipelines.startLater();
    await settle();
    expect(held.held()).toEqual([]);
    expect(held.asked.filter(later)).toEqual([]);
    expect(state.settled).toBe("rejected");
    await expect(engine.pipelinesReady).rejects.toSatisfy(
      (error: unknown) => (error as Error).name === "AbortError",
    );
    expect(unhandled).toEqual([]);
  });

  it("rejects when nobody read the promise, without an unhandled rejection", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held, false);
    engine.destroy();
    await settle();
    expect(unhandled).toEqual([]);
  });
});

describe("a destroy during the later round", () => {
  it("rejects pipelinesReady with an AbortError, reports nothing for the compiles it cancels, and clears its timers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const state = track(engine.pipelinesReady);
    await settle();
    expect(held.held().length).toBeGreaterThan(0);
    engine.destroy();
    await settle();
    expect(state.settled).toBe("rejected");
    expectAbort(state.error);
    // Compiles that fail after it, as a destroyed device's do: no report,
    // and no unhandled rejection.
    held.fail();
    await settle();
    expect(engine.errors.filter((e) => e.kind === "pipeline")).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  it("drops a failure report waiting for its task: the destroy is the end", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const state = track(engine.pipelinesReady);
    held.fail((label) => label === "opaque.lines");
    // The failure is seen (a microtask), its report is a task later.
    await Promise.resolve();
    await Promise.resolve();
    engine.destroy();
    await settle();
    expect(state.settled).toBe("rejected");
    expectAbort(state.error);
    expect(engine.errors.filter((e) => e.kind === "pipeline")).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  it("keeps the outcome of a promise that settled before the destroy", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const ready = engine.pipelinesReady;
    held.releaseAll();
    await ready;
    engine.destroy();
    await settle();
    await expect(ready).resolves.toBe(undefined);
    await expect(engine.pipelinesReady).resolves.toBe(undefined);
    expect(unhandled).toEqual([]);
  });

  it("says the same on a device that reports its loss as a destroy, whichever comes first", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const state = track(engine.pipelinesReady);
    held.lose("destroyed by the host");
    engine.destroy();
    await settle();
    expect(state.settled).toBe("rejected");
    expect(unhandled).toEqual([]);
  });
});

describe("a destroy with a batch waiting on a later pipeline", () => {
  it("rejects whenReady(view) with an AbortError, and no tick listener outlives it", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { view } = lineView(engine);
    const before = tickListeners(engine);
    const waiting = engine.whenReady(view, { timeoutMs: 60_000 });
    const state = track(waiting);
    expect(tickListeners(engine)).toBe(before + 1);
    await settle();
    // The loop is stopped and the line batch waits for opaque.lines.
    expect(state.settled).toBeUndefined();
    engine.destroy();
    await settle();
    expect(state.settled).toBe("rejected");
    expectAbort(state.error);
    expect(tickListeners(engine)).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it("calls no tick listener after the destroy, a host's own included", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const before = tickListeners(engine);
    engine.onAfterTick(() => {});
    expect(tickListeners(engine)).toBe(before + 1);
    engine.destroy();
    expect(tickListeners(engine)).toBe(0);
  });

  it("rejects whenReady called after the destroy at once, leaving nothing behind", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { view } = lineView(engine);
    engine.destroy();
    const timers = vi.spyOn(globalThis, "setTimeout");
    const after = engine.whenReady(view, { timeoutMs: 60_000 });
    await expect(after).rejects.toSatisfy((error: unknown) => {
      expectAbort(error);
      return true;
    });
    expect(tickListeners(engine)).toBe(0);
    // Its time limit was never started.
    expect(timers).not.toHaveBeenCalled();
  });

  it("rejects whenReady with an AbortError when the view's world is removed, without a tick", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { world, view } = lineView(engine);
    const waiting = engine.whenReady(view);
    const state = track(waiting);
    const before = tickListeners(engine);
    engine.removeWorld(world);
    await settle();
    expect(state.settled).toBe("rejected");
    expectAbort(state.error);
    expect(tickListeners(engine)).toBe(before - 1);
    expect(unhandled).toEqual([]);
  });

  it("rejects whenReady with an AbortError when the view is removed, without a tick", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { view } = lineView(engine);
    const waiting = engine.whenReady(view);
    const state = track(waiting);
    const before = tickListeners(engine);
    engine.removeView(view);
    await settle();
    expect(state.settled).toBe("rejected");
    expectAbort(state.error);
    expect((state.error as DOMException).message).toContain("view was removed");
    expect(tickListeners(engine)).toBe(before - 1);
    expect(unhandled).toEqual([]);
  });

  it("holds a shader swap's wait no longer once the world is destroyed", async () => {
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { ShaderSwap } =
      await import("../packages/core/src/scene/ShaderSwap.ts");
    const { CustomShader } =
      await import("../packages/core/src/scene/CustomShader.ts");
    const { world } = lineView(engine);
    const draw = world.addDraw({
      mesh: world.addMesh(edges),
      origin: new Float64Array(3),
    });
    const applied: unknown[] = [];
    const swap = new ShaderSwap({
      world,
      draws: () => [draw],
      apply: (shader) => applied.push(shader),
    });
    swap.request(
      undefined,
      new CustomShader({ label: "x", fragment: "fn fragmentMain() {}" }),
    );
    expect(swap.pending).toBe(true);
    engine.removeWorld(world);
    expect(swap.pending).toBe(false);
    // The pipelines it waited for are made now: it no longer looks.
    held.releaseAll();
    await settle();
    expect(applied).toEqual([]);
    expect(unhandled).toEqual([]);
  });
});
