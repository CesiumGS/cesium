// Engine.create resolves once a first frame's pipelines are made, and the
// rest compile after it (CS-1711): the engine's surface pipelines for kinds
// a first frame doesn't have (lines, point sets, instances, patch draws)
// and translucency. A batch that needs one of them waits for it by name,
// drawn in no pass until it is made; a later compile that fails is reported
// through the engine's errors; after a lost device, none is. On a fake device
// whose pipeline compiles are held until released (`heldDevice`). Node only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  FIRST_SURFACE_KEYS,
  LATER_SURFACE_KEYS,
  isWindowOnlyKey,
  SURFACE_KEYS,
} from "../packages/core/src/scene/RenderContext.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { MaterialFlags } from "../packages/core/src/render/layout.ts";
import { translucentKeyOf } from "../packages/core/src/render/world/surfaceKeys.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import {
  fakeDevice,
  heldDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
  type HeldDevice,
} from "./fakeGpu.ts";

let made: Engine[] = [];
afterEach(() => {
  for (const engine of made) {
    engine.destroy();
  }
  made = [];
  vi.restoreAllMocks();
});

/** Lets every promise chain that can move, move: the fake device answers at once. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * The labels of the later round's pipelines: the engine's surface
 * pipelines for lines, point sets, instances, patch draws and translucency
 * (RenderContext.ts `LATER_SURFACE_KEYS`).
 */
const later = (label: string): boolean =>
  /^(opaque\.(lines|points|instanced|patch)|translucent\.(list|moments|color)|(depth|shadow|height|prepass|pick)\.patch)/.test(
    label,
  );

/** An engine whose later round is held (`holdOnly`). */
async function create(held: HeldDevice): Promise<Engine> {
  installGpuGlobals();
  installFakeNavigator(held.device, personas["m2-chrome"]);
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create({ warnings: false });
  engine.stop();
  made.push(engine);
  // The fake's workers never answer: the round starts as it would once they
  // do (CS-1720, test/engineCreateKernels.test.ts has the wait itself).
  engine.ctx.pipelines.startLater();
  return engine;
}

const square: MeshData = {
  positions: new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
};

/** Two edges: a line mesh, drawn with `opaqueLines` (a later pipeline). */
const edges: MeshData = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]),
  indices: new Uint32Array([0, 1, 1, 2]),
  topology: "line-list",
};

/** Counts each bundle's indirect draws, by label, and the pipelines set in any. */
function recordingBundles(engine: Engine, held: HeldDevice) {
  const state = {
    draws: new Map<string, number>(),
    pipelines: new Set<string>(),
  };
  const device = engine.gpu.device as unknown as Record<string, unknown>;
  const encoderOf = device.createRenderBundleEncoder as (
    d: GPURenderBundleEncoderDescriptor,
  ) => GPURenderBundleEncoder;
  device.createRenderBundleEncoder = (d: GPURenderBundleEncoderDescriptor) => {
    const label = d.label ?? "";
    const encoder = encoderOf(d) as unknown as Record<string, unknown>;
    encoder.drawIndexedIndirect = () => {
      state.draws.set(label, (state.draws.get(label) ?? 0) + 1);
    };
    encoder.setPipeline = (pipeline: unknown) => {
      state.pipelines.add(held.labelOf(pipeline) ?? "?");
    };
    return encoder as unknown as GPURenderBundleEncoder;
  };
  return {
    get draws() {
      return state.draws;
    },
    get pipelines() {
      return state.pipelines;
    },
    reset() {
      state.draws = new Map();
      state.pipelines = new Set();
    },
  };
}

/** A render pass that keeps the pipelines set in it and counts its draws. */
function recordingPass(held: HeldDevice) {
  const state = { pipelines: [] as string[], draws: 0 };
  const encoder = new Proxy(
    {},
    {
      get: (_t, key) => {
        if (key === "setPipeline") {
          return (pipeline: unknown) =>
            state.pipelines.push(held.labelOf(pipeline) ?? "?");
        }
        if (typeof key === "string" && key.startsWith("draw")) {
          return () => state.draws++;
        }
        return () => {};
      },
    },
  ) as GPURenderPassEncoder;
  return {
    encoder,
    get pipelines() {
      return state.pipelines;
    },
    get draws() {
      return state.draws;
    },
    reset() {
      state.pipelines = [];
      state.draws = 0;
    },
  };
}

/**
 * The later round's surface pipelines on a context without the pick
 * window's switch (scene/pickWindow.ts), the default: its own keys aren't
 * made (`WINDOW_ONLY_KEYS`).
 */
const LATER_ASKED = LATER_SURFACE_KEYS.filter((key) => !isWindowOnlyKey(key));

describe("Engine.create's later round", () => {
  it("splits the engine's surface pipelines in two, each once", () => {
    expect(LATER_SURFACE_KEYS.length + FIRST_SURFACE_KEYS.length).toBe(
      SURFACE_KEYS.length,
    );
    expect(new Set([...FIRST_SURFACE_KEYS, ...LATER_SURFACE_KEYS]).size).toBe(
      SURFACE_KEYS.length,
    );
  });

  it("resolves with the later compiles still held, and makes them after", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { pipelines } = engine.ctx;
    // Every later pipeline is asked for, and none is made yet.
    expect(held.held().sort()).toEqual(held.asked.filter(later).sort());
    expect(held.held()).toHaveLength(LATER_ASKED.length);
    expect(pipelines.laterAllMade()).toBe(false);
    // One read before it is made is a draw that didn't wait: it says so.
    expect(() => pipelines.translucentMoments).toThrow(
      /translucentMoments pipeline is still compiling/,
    );
    // The first round's are there.
    expect(pipelines.opaque).toBeDefined();
    expect(pipelines.surfaceState(FIRST_SURFACE_KEYS, () => {})).toBe("made");

    held.releaseAll();
    await pipelines.laterSettled();
    expect(pipelines.laterAllMade()).toBe(true);
    expect(held.labelOf(pipelines.translucentMoments)).toBe(
      "translucent.moments",
    );
    expect(pipelines.surfaceState(SURFACE_KEYS, () => {})).toBe("made");
  });

  it("holds a batch that needs a later pipeline out of every pass until that one is made", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const wake = vi.spyOn(engine.ctx, "wake");
    // Indirect draws and pipelines set in each bundle, by its label.
    let draws = new Map<string, number>();
    const set = new Set<string>();
    const device = engine.gpu.device as unknown as Record<string, unknown>;
    const encoderOf = device.createRenderBundleEncoder as (
      d: GPURenderBundleEncoderDescriptor,
    ) => GPURenderBundleEncoder;
    device.createRenderBundleEncoder = (
      d: GPURenderBundleEncoderDescriptor,
    ) => {
      const label = d.label ?? "";
      const encoder = encoderOf(d) as unknown as Record<string, unknown>;
      encoder.drawIndexedIndirect = () => {
        draws.set(label, (draws.get(label) ?? 0) + 1);
      };
      encoder.setPipeline = (pipeline: unknown) => {
        set.add(held.labelOf(pipeline) ?? "?");
      };
      return encoder as unknown as GPURenderBundleEncoder;
    };
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
    // A plain mesh (the first round's pipelines) and an instanced one: its
    // opaque pass needs `opaqueInstanced` (later), its shadows `shadow`
    // (first), so without the wait it would cast a shadow and not show.
    world.addDraw({ mesh: world.addMesh(square), origin: new Float64Array(3) });
    const matrices = new Float32Array(32);
    matrices.set(m4.mat4(), 0);
    matrices.set(m4.mat4(), 16);
    world.addDraw({
      mesh: world.addMesh(square),
      origin: new Float64Array([4, 0, 0]),
      instances: { matrices },
    });
    const frame = () => {
      draws = new Map();
      set.clear();
      world.prepareFrame();
      world.depthBundle();
      world.prepassBundle();
      world.shadowBundle();
    };

    frame();
    // The plain one is in every pass; the instanced one in none.
    expect(draws.get("world.bundle")).toBe(1);
    expect(draws.get("world.shadowBundle")).toBe(1);
    expect(draws.get("world.prepassBundle")).toBe(1);
    expect([...set].filter(later)).toEqual([]);
    expect(world.ready()).toBe(false);

    // Only its own pipeline is waited for: the rest of the round still waits.
    held.release((label) => label === "opaque.instanced");
    await settle();
    expect(engine.ctx.pipelines.laterAllMade()).toBe(false);
    expect(wake).toHaveBeenCalled();
    frame();
    expect(draws.get("world.bundle")).toBe(2);
    expect(draws.get("world.shadowBundle")).toBe(2);
    expect(draws.get("world.prepassBundle")).toBe(2);
    expect(set).toContain("opaque.instanced");
    expect(world.ready()).toBe(true);
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
  });

  it("holds a shader swap until the engine's pipelines its draws need are made", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { ShaderSwap } =
      await import("../packages/core/src/scene/ShaderSwap.ts");
    const { CustomShader } =
      await import("../packages/core/src/scene/CustomShader.ts");
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
    const matrices = new Float32Array(16);
    matrices.set(m4.mat4(), 0);
    const draw = world.addDraw({
      mesh: world.addMesh(square),
      origin: new Float64Array(3),
      instances: { matrices },
    });
    const applied: unknown[] = [];
    const swap = new ShaderSwap({
      world,
      draws: () => [draw],
      apply: (shader) => applied.push(shader),
    });
    // Back to the engine's own stages: they are there but for the later
    // round, which the instanced draw's opaque pass needs.
    swap.request(
      undefined,
      new CustomShader({ label: "x", fragment: "fn fragmentMain() {}" }),
    );
    expect(swap.pending).toBe(true);
    expect(applied).toEqual([]);
    held.release((label) => label === "opaque.instanced");
    await settle();
    expect(applied).toEqual([undefined]);
    expect(swap.pending).toBe(false);
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
  });

  it("marks a held batch only the translucent passes draw as not ready, and keeps it out of those passes", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
    world.addDraw({ mesh: world.addMesh(square), origin: new Float64Array(3) });
    // Blended only, as an opacity below 1 makes it: in no bundle, drawn by
    // the translucent passes alone, whose pipelines are the later round's.
    const glass = world.materialWithFlags(
      world.addMaterial({}),
      MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
    );
    world.addDraw({
      mesh: world.addMesh(square),
      origin: new Float64Array([4, 0, 0]),
      material: glass,
    });
    const pass = recordingPass(held);
    const translucent = () => {
      pass.reset();
      world.encodeTranslucent(
        pass.encoder,
        (doubleSided, patches) =>
          translucentKeyOf("translucentMoments", doubleSided, patches),
        {} as GPUBindGroup,
      );
    };

    world.prepareFrame();
    expect(world.ready()).toBe(false);
    translucent();
    expect(pass.pipelines).toEqual([]);
    expect(pass.draws).toBe(0);

    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    world.prepareFrame();
    expect(world.ready()).toBe(true);
    translucent();
    expect(pass.pipelines).toEqual(["translucent.moments"]);
    expect(pass.draws).toBe(1);
  });

  it("after a later compile fails, keeps its batch out of every pass for good, reports it once, and the frames go on", async () => {
    installGpuGlobals();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      held.holdOnly(later);
      const engine = await create(held);
      const bundles = recordingBundles(engine, held);
      const world = engine.createWorld({
        maxDraws: 4,
        vertexBytes: 1 << 16,
        indexBytes: 1 << 16,
      });
      world.addDraw({
        mesh: world.addMesh(square),
        origin: new Float64Array(3),
      });
      world.addDraw({
        mesh: world.addMesh(edges),
        origin: new Float64Array([4, 0, 0]),
      });
      engine.addView({ target: new OffscreenTarget(64, 48), world });
      held.fail((label) => label === "opaque.lines");
      held.releaseAll();
      await engine.ctx.pipelines.laterSettled();
      await settle();
      const reported = engine.errors.filter((e) => e.kind === "pipeline");
      expect(reported).toHaveLength(1);
      expect(reported[0]!.message).toContain(
        'render pipeline "opaque.lines" failed',
      );
      expect(reported[0]!.message).toContain("fake compile failure");
      expect(reported[0]!.message).toContain("not drawn");
      // Every other later pipeline was made, but not all were.
      expect(engine.ctx.pipelines.laterAllMade()).toBe(false);
      expect(engine.ctx.pipelines.surfaceState(["opaqueLines"], () => {})).toBe(
        "failed",
      );
      expect(() => engine.ctx.pipelines.opaqueLines).toThrow(
        /opaqueLines pipeline failed/,
      );

      // Ticks render on: the square is drawn, the lines in no pass.
      for (let tick = 0; tick < 3; tick++) {
        bundles.reset();
        // Recorded again each tick, as a pipeline settling records it.
        world.shaderReady();
        expect(() => engine.renderFrame()).not.toThrow();
        expect(bundles.draws.get("world.bundle")).toBe(1);
        expect([...bundles.pipelines]).not.toContain("opaque.lines");
      }
      // A batch that never draws isn't waited for (as a broken texture
      // set): the failure is in the engine's errors.
      expect(world.ready()).toBe(true);
      expect(engine.errors.filter((e) => e.kind !== "pipeline")).toEqual([]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("waits, without a throw, for the translucent pipelines a ghosting clip added mid-round needs, then draws", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
    world.addDraw({ mesh: world.addMesh(square), origin: new Float64Array(3) });
    const pass = recordingPass(held);
    const translucent = () => {
      pass.reset();
      world.encodeTranslucent(
        pass.encoder,
        (doubleSided, patches) =>
          translucentKeyOf("translucentMoments", doubleSided, patches),
        {} as GPUBindGroup,
        false,
        true,
      );
    };
    // Without a ghosting clip the square needs no later pipeline: "made".
    world.prepareFrame();
    expect(world.ready()).toBe(true);
    // A clip that ghosts what it removes: the translucent passes draw the
    // square too, and their pipelines are still compiling.
    world.addClip({
      frame: { name: "test frame" },
      shapes: [{ kind: "plane", point: [0, 0, 1], normal: [0, 0, 1] }],
      effect: { kind: "translucent", alpha: 0.3 },
    });
    for (let tick = 0; tick < 3; tick++) {
      world.prepareFrame();
      expect(() => translucent()).not.toThrow();
      expect(pass.pipelines).toEqual([]);
      expect(world.ready()).toBe(false);
    }
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    world.prepareFrame();
    expect(world.ready()).toBe(true);
    translucent();
    expect(pass.pipelines).toEqual(["translucent.moments"]);
    expect(pass.draws).toBe(1);
  });

  it("draws a batch again once the ghosting clip is removed, if its pipelines no longer include the failed one", async () => {
    installGpuGlobals();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const bundles = recordingBundles(engine, held);
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
    world.addDraw({ mesh: world.addMesh(square), origin: new Float64Array(3) });
    engine.addView({ target: new OffscreenTarget(64, 48), world });
    const clip = world.addClip({
      frame: { name: "test frame" },
      shapes: [{ kind: "plane", point: [0, 0, 1], normal: [0, 0, 1] }],
      effect: { kind: "translucent", alpha: 0.3 },
    });
    held.fail((label) => label.startsWith("translucent."));
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    // Failed translucent pipelines: the ghosted square is in no pass.
    for (let tick = 0; tick < 2; tick++) {
      bundles.reset();
      expect(() => engine.renderFrame()).not.toThrow();
      expect(bundles.draws.get("world.bundle") ?? 0).toBe(0);
    }
    world.removeClip(clip);
    bundles.reset();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(bundles.draws.get("world.bundle")).toBe(1);
  });

  it("ends a shader swap whose draws need a later pipeline that failed", async () => {
    installGpuGlobals();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const { ShaderSwap } =
      await import("../packages/core/src/scene/ShaderSwap.ts");
    const { CustomShader } =
      await import("../packages/core/src/scene/CustomShader.ts");
    const world = engine.createWorld({
      maxDraws: 4,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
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
    // The failed one settles last: the swap still hears of it and ends.
    held.release((label) => label !== "opaque.lines");
    await settle();
    expect(swap.pending).toBe(true);
    held.fail();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    expect(swap.pending).toBe(false);
    expect(applied).toEqual([]);
  });

  it("reports nothing of the round after the device is lost, and a context made again asks for its own", async () => {
    installGpuGlobals();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      held.holdOnly(later);
      const engine = await create(held);
      // The engine asks for a replacement: a device of its own (the fake
      // navigator would hand back the lost one).
      installFakeNavigator(
        fakeDevice(personas["m2-chrome"].limits),
        personas["m2-chrome"],
      );
      // On the lost device the later compiles fail, seen before the loss
      // is: the loss is the report all the same.
      held.fail();
      held.lose();
      await engine.ctx.pipelines.laterSettled();
      await settle();
      expect(engine.errors.filter((e) => e.kind === "pipeline")).toEqual([]);
      expect(unhandled).toEqual([]);

      // The round belongs to the context: one made on another device asks
      // for its own there (CS-1645 will make one on the replacement).
      const again = heldDevice();
      again.holdOnly(later);
      const next = await create(again);
      expect(again.held()).toHaveLength(LATER_ASKED.length);
      again.releaseAll();
      await next.ctx.pipelines.laterSettled();
      expect(next.ctx.pipelines.laterAllMade()).toBe(true);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});

// `engine.pipelinesReady` (CS-1719): the public promise over the later
// round. It resolves once every pipeline is made, rejects with the
// "pipeline" error's message at a failure, never unhandled, and belongs to
// the render context: a context made again gives a new one.
describe("Engine.pipelinesReady", () => {
  /** Whether `promise` has settled, and how, after the queue drains. */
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

  it("resolves only once the last later compile is made, the same promise on every read", async () => {
    installGpuGlobals();
    const held = heldDevice();
    held.holdOnly(later);
    const engine = await create(held);
    const ready = engine.pipelinesReady;
    expect(engine.pipelinesReady).toBe(ready);
    const state = track(ready);
    const last = held.held().at(-1)!;
    held.release((label) => label !== last);
    await settle();
    expect(held.held()).toEqual([last]);
    expect(state.settled).toBeUndefined();
    held.release();
    await ready;
    expect(state.settled).toBe("resolved");
    expect(engine.ctx.pipelines.laterAllMade()).toBe(true);
    expect(engine.errors).toEqual([]);
  });

  it("rejects at a failed compile with its pipeline error's message, which is in errors first, and nothing is unhandled", async () => {
    installGpuGlobals();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // No one awaits this engine's promise.
      const quiet = heldDevice();
      quiet.holdOnly(later);
      await create(quiet);
      quiet.fail((label) => label === "opaque.lines");
      quiet.releaseAll();
      await settle();
      expect(unhandled).toEqual([]);

      const held = heldDevice();
      held.holdOnly(later);
      const engine = await create(held);
      let reportedFirst: string[] | undefined;
      const ready = engine.pipelinesReady.catch((error: unknown) => {
        reportedFirst = engine.errors
          .filter((e) => e.kind === "pipeline")
          .map((e) => e.message);
        throw error;
      });
      held.fail((label) => label === "opaque.lines");
      held.releaseAll();
      const error = await ready.then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain('render pipeline "opaque.lines" failed');
      expect(message).toContain("fake compile failure");
      expect(reportedFirst).toEqual([message]);
      await settle();
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("rejects on a lost device, and a context made again gives a new promise that settles with its own round", async () => {
    installGpuGlobals();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      held.holdOnly(later);
      const engine = await create(held);
      const first = track(engine.pipelinesReady);
      // The engine asks for a replacement: a device of its own.
      installFakeNavigator(
        fakeDevice(personas["m2-chrome"].limits),
        personas["m2-chrome"],
      );
      held.lose("gone");
      await settle();
      expect(first.settled).toBe("rejected");
      expect((first.error as Error).message).toBe(
        "The GPU device was lost before every pipeline was made (gone).",
      );
      // The loss is the report: no "pipeline" error for the round.
      held.fail();
      await settle();
      expect(engine.errors.filter((e) => e.kind === "pipeline")).toEqual([]);

      // A context made again, on another device: a promise of its own,
      // held until its own round is made.
      const again = heldDevice();
      again.holdOnly(later);
      const next = await create(again);
      expect(next.ctx).not.toBe(engine.ctx);
      expect(next.pipelinesReady).not.toBe(engine.pipelinesReady);
      const second = track(next.pipelinesReady);
      await settle();
      expect(second.settled).toBeUndefined();
      again.releaseAll();
      await next.pipelinesReady;
      expect(second.settled).toBe("resolved");
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("says the engine was destroyed when the device is lost to a destroy mid-round, or before the round starts", async () => {
    const { LaterPipelines } =
      await import("../packages/core/src/gpu/laterPipelines.ts");
    const round = new LaterPipelines(["a", "b"], never);
    round.arm(() => {}, Promise.resolve({ reason: "destroyed", message: "" }));
    round.start();
    await expect(round.made).rejects.toThrow(
      "The engine was destroyed before every pipeline was made.",
    );
    // A destroy is an AbortError, which a host tells from a failure by name
    // (CS-1723), not a plain Error.
    await expect(round.made).rejects.toMatchObject({ name: "AbortError" });
    // Armed and never started (CS-1720: the workers hadn't answered): the
    // same, and `settled` settles too.
    const waiting = new LaterPipelines(["a", "b"], never);
    waiting.arm(
      () => {},
      Promise.resolve({ reason: "destroyed", message: "" }),
    );
    await expect(waiting.made).rejects.toThrow(
      "The engine was destroyed before every pipeline was made.",
    );
    await expect(waiting.settled).resolves.toBe(undefined);
    // A loss fails the keys not made, so a wait for one gives up (CS-1720):
    // one compiling, and one never begun.
    const lossy = new LaterPipelines(["a", "b"], never);
    let lose!: (info: { message: string }) => void;
    lossy.arm(
      () => {},
      new Promise<{ message: string }>((resolve) => (lose = resolve)),
    );
    let called = 0;
    expect(lossy.state(["a"], () => called++)).toBe("waiting");
    expect(lossy.state(["b"], () => called++, false)).toBe("waiting");
    lose({ message: "gone" });
    await expect(lossy.made).rejects.toThrow(/device was lost/);
    expect(called).toBe(2);
    expect(lossy.state(["a", "b"], () => {})).toBe("failed");
    // A start before the round is armed is a mistake: it says so.
    expect(() => new LaterPipelines(["a"], never).start()).toThrow(
      /started before it was armed/,
    );
    // An empty round is made at once.
    await expect(new LaterPipelines([], never).made).resolves.toBe(undefined);
  });
});

describe("LaterPipelines.destroy", () => {
  it("ends the round at once as a loss does, with an AbortError, whatever the device says later", async () => {
    const { LaterPipelines } =
      await import("../packages/core/src/gpu/laterPipelines.ts");
    let lose!: (info: { reason: string; message: string }) => void;
    const asked: string[] = [];
    const round = new LaterPipelines(["a", "b", "c"], (key) => {
      asked.push(key);
      return never();
    });
    round.arm(
      () => {},
      new Promise<{ reason: string; message: string }>(
        (resolve) => (lose = resolve),
      ),
    );
    let called = 0;
    expect(round.state(["a"], () => called++)).toBe("waiting");
    round.destroy();
    await expect(round.made).rejects.toMatchObject({ name: "AbortError" });
    await expect(round.settled).resolves.toBe(undefined);
    // What waits for a pipeline is called, to give up; nothing more starts.
    expect(called).toBe(1);
    expect(round.state(["a"], () => {})).toBe("failed");
    // Only "a", which the wait above demanded, was ever asked for.
    round.start();
    expect(asked).toEqual(["a"]);
    // The device's own report of the destroy changes nothing.
    lose({ reason: "destroyed", message: "" });
    await Promise.resolve();
    await expect(round.made).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps a resolved round resolved, and drops a failure report waiting for its task", async () => {
    vi.useFakeTimers();
    try {
      const { LaterPipelines } =
        await import("../packages/core/src/gpu/laterPipelines.ts");
      const done = new LaterPipelines(["a"], () =>
        Promise.resolve({} as GPURenderPipeline),
      );
      done.arm(() => {}, new Promise(() => {}));
      done.start();
      await done.made;
      done.destroy();
      await expect(done.made).resolves.toBe(undefined);

      const reports: string[] = [];
      const failing = new LaterPipelines(["a", "b"], (key) =>
        key === "a" ? Promise.reject(new Error("no")) : never(),
      );
      failing.arm((message) => reports.push(message), new Promise(() => {}));
      failing.start();
      await Promise.resolve();
      await Promise.resolve();
      // The report is a task away: one timer.
      expect(vi.getTimerCount()).toBe(1);
      failing.destroy();
      expect(vi.getTimerCount()).toBe(0);
      await vi.runAllTimersAsync();
      expect(reports).toEqual([]);
      await expect(failing.made).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      vi.useRealTimers();
    }
  });
});

/** A compile that never settles. */
function never(): Promise<GPURenderPipeline> {
  return new Promise(() => {});
}
