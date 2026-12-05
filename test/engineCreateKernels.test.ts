// The render context's kernels for features off at a first frame compile in
// the later round (CS-1720), and the round starts once the content workers
// answer, or after a bound. A feature turned on before its kernels are made
// waits for them by name: the view goes without it and isn't ready, a pick
// or a ray cast waits, a blended batch waits; once made, it draws. A kernel
// that fails is reported once, its feature stays off, and the ticks go on.
// On a fake device whose pipeline compiles are held until released
// (`heldDevice`). Node only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  KERNEL_FEATURES,
  LATER_KERNEL_KEYS,
  LATER_ROUND_ORDER,
} from "../packages/core/src/scene/RenderContext.ts";
import { startAfter } from "../packages/core/src/scene/laterRound.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { MaterialFlags } from "../packages/core/src/render/layout.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { WATCHDOG_PONG } from "../packages/core/src/io/workerWatchdog.ts";
import { boxBrep } from "./brepFixtures.ts";
import {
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
  vi.useRealTimers();
});

/** Lets every promise chain that can move, move: the fake device answers at once. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** The labels of the context's kernels the later round makes (CS-1720). */
const KERNEL_LABELS = [
  "cull.cullRecordsOccluded",
  "cull.cullInstancesOccluded",
  "cull.writeDrawArgsOccluded",
  "cull.retestOccluded",
  "cull.points",
  "cull.pointArgs",
  "dice.patches",
  "dice.patchArgs",
  "splats",
  "ao.trace",
  "ao.denoise",
  "fxaa",
  "overlay",
  "pickDomain.gather",
  "pickDomain.triangle",
  "raycast",
  "raycast.feature",
  "translucent.sort",
  "composite.exact",
  "composite.moments",
  "hzb.level0",
  "hzb.level0Pixels",
  "hzb.reduce",
  "occlusionQuery",
];
const kernel = (label: string): boolean =>
  KERNEL_LABELS.includes(label) || label === "pick";

/** The content workers the engine starts, each of which a test can make answer. */
function recordingWorkers(): { answer(): void; started(): number } {
  const workers: Array<{ onmessage: ((e: MessageEvent) => void) | null }> = [];
  (globalThis as Record<string, unknown>).Worker = class {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: unknown = null;
    constructor() {
      workers.push(this);
    }
    postMessage(): void {}
    terminate(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  };
  return {
    // A watchdog's answer: the first message a worker sends back.
    answer() {
      workers[0]!.onmessage!({
        data: { type: WATCHDOG_PONG, seq: 0 },
      } as MessageEvent);
    },
    started: () => workers.length,
  };
}

/**
 * An engine on `held`, its later round not started: the fake's workers don't
 * answer. From then on `held` holds the compiles `hold` passes (a first
 * round's surface pipeline shares the pick kernel's label, "pick", so only
 * then).
 */
async function create(
  held: HeldDevice,
  hold: (label: string) => boolean = kernel,
): Promise<Engine> {
  installGpuGlobals();
  installFakeNavigator(held.device, personas["m2-chrome"]);
  held.holdOnly((label) => KERNEL_LABELS.includes(label));
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create({ warnings: false });
  engine.stop();
  made.push(engine);
  held.holdOnly(hold);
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

function squareWorld(engine: Engine) {
  const world = engine.createWorld({
    maxDraws: 4,
    vertexBytes: 1 << 16,
    indexBytes: 1 << 16,
  });
  world.addDraw({ mesh: world.addMesh(square), origin: new Float64Array(3) });
  return world;
}

describe("the render context's later kernels (CS-1720)", () => {
  it("names each later kernel once, by feature, and none of them is the first round's", () => {
    expect(new Set(LATER_KERNEL_KEYS).size).toBe(LATER_KERNEL_KEYS.length);
    for (const keys of Object.values(KERNEL_FEATURES)) {
      for (const key of keys) {
        expect(LATER_KERNEL_KEYS).toContain(key);
      }
    }
    expect(LATER_KERNEL_KEYS).toHaveLength(KERNEL_LABELS.length + 1);
  });

  it("asks for the kernels of the features on by default first: culling by occlusion and the tiles' queries", async () => {
    const onByDefault = new Set<string>([
      ...KERNEL_FEATURES.occlusionCulling,
      ...KERNEL_FEATURES.tileOcclusion,
    ]);
    expect(new Set(LATER_ROUND_ORDER.slice(0, onByDefault.size))).toEqual(
      onByDefault,
    );
    const held = heldDevice();
    const engine = await create(held);
    const before = held.asked.length;
    engine.ctx.pipelines.startLater();
    expect(held.asked.slice(before, before + onByDefault.size).sort()).toEqual([
      "cull.cullInstancesOccluded",
      "cull.cullRecordsOccluded",
      "cull.retestOccluded",
      "cull.writeDrawArgsOccluded",
      "hzb.level0",
      "hzb.level0Pixels",
      "hzb.reduce",
      "occlusionQuery",
    ]);
  });

  it("asks for none of them before the content workers answer, and every one once they do", async () => {
    const workers = recordingWorkers();
    const held = heldDevice();
    const engine = await create(held);
    await settle();
    expect(workers.started()).toBeGreaterThan(0);
    for (const label of KERNEL_LABELS) {
      expect(held.asked, label).not.toContain(label);
    }
    expect(engine.ctx.pipelines.laterAllMade()).toBe(false);

    workers.answer();
    await settle();
    for (const label of KERNEL_LABELS) {
      expect(held.asked, label).toContain(label);
    }
    // The later surface pipelines start with them.
    expect(held.asked).toContain("translucent.moments");
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    expect(engine.ctx.pipelines.laterAllMade()).toBe(true);
  });

  it("starts the round after the bound when the signal never comes, once, and not after a cancel", async () => {
    vi.useFakeTimers();
    let starts = 0;
    startAfter(() => starts++, new Promise(() => {}), 1000);
    vi.advanceTimersByTime(999);
    expect(starts).toBe(0);
    vi.advanceTimersByTime(1);
    expect(starts).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(starts).toBe(1);

    // The signal first: once, and the bound is let go.
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let early = 0;
    startAfter(() => early++, answered, 1000);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(early).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(early).toBe(1);

    // Canceled (the engine destroyed first): never.
    let canceled = 0;
    const cancel = startAfter(() => canceled++, new Promise(() => {}), 1000);
    cancel();
    vi.advanceTimersByTime(2000);
    expect(canceled).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("draws a view without ambient occlusion, as not ready, until its kernels are made, starting them at once", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const world = squareWorld(engine);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world,
      ambientOcclusion: true,
    });
    expect(() => engine.renderFrame()).not.toThrow();
    const frame = engine.raster.viewFrames.get(view)!;
    expect(frame.ambient).toBe(false);
    expect(engine.kernelsWaiting(view)).toBe(true);
    // Asked for at once, ahead of the round; the round's others are not.
    expect(held.held()).toEqual(
      expect.arrayContaining(["ao.trace", "ao.denoise"]),
    );
    expect(held.asked).not.toContain("fxaa");

    held.release((label) => label.startsWith("ao."));
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(frame.ambient).toBe(true);
    expect(engine.kernelsWaiting(view)).toBe(false);
    // The round's others still wait for the workers, and nothing reads them.
    expect(held.asked).not.toContain("fxaa");
  });

  it("clears a view's gap on the next tick once the feature waiting for its kernels is turned off", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: squareWorld(engine),
      ambientOcclusion: true,
    });
    engine.renderFrame();
    expect(engine.kernelsWaiting(view)).toBe(true);
    view.ambientOcclusion = false;
    engine.renderFrame();
    expect(engine.kernelsWaiting(view)).toBe(false);
  });

  it("draws a view's overlays only once their kernel is made, not ready until then", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: squareWorld(engine),
    });
    view.overlays.push({
      positions: new Float64Array([0, 0, 0, 1, 0, 0]),
      count: 2,
      color: [1, 0, 0, 1],
    });
    expect(() => engine.renderFrame()).not.toThrow();
    expect(engine.kernelsWaiting(view)).toBe(true);
    expect(held.held()).toContain("overlay");
    held.release((label) => label === "overlay");
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(engine.kernelsWaiting(view)).toBe(false);
  });

  it("holds a point set out of the cull and the splats, as not ready, until the point kernels are made", async () => {
    const held = heldDevice();
    // The point sets' surface pipeline is made: only the kernels wait.
    const engine = await create(
      held,
      (label) => label.startsWith("cull.point") || label === "splats",
    );
    engine.ctx.pipelines.startLater();
    const world = squareWorld(engine);
    world.addDraw({
      mesh: world.addPointMesh(4),
      origin: new Float64Array([0, 0, 0]),
      billboard: { size: 1 },
    });
    engine.addView({ target: new OffscreenTarget(64, 48), world });
    await settle();
    expect(world.raster.pointDraws.size).toBe(1);
    expect(() => engine.renderFrame()).not.toThrow();
    expect(world.ready()).toBe(false);

    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(world.ready()).toBe(true);
  });

  it("asks for nothing once destroyed before the workers answer", async () => {
    const workers = recordingWorkers();
    const held = heldDevice();
    const engine = await create(held);
    engine.destroy();
    made = made.filter((e) => e !== engine);
    workers.answer();
    await settle();
    for (const label of KERNEL_LABELS) {
      expect(held.asked, label).not.toContain(label);
    }
  });

  it("presents without FXAA, as not ready, until its kernel is made", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: squareWorld(engine),
      fxaa: true,
    });
    expect(() => engine.renderFrame()).not.toThrow();
    expect(engine.kernelsWaiting(view)).toBe(true);
    expect(held.held()).toContain("fxaa");
    held.release((label) => label === "fxaa");
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(engine.kernelsWaiting(view)).toBe(false);
  });

  it("culls by the frustum alone until the occlusion kernels are made, with no gap and nothing asked ahead of the round", async () => {
    const workers = recordingWorkers();
    const held = heldDevice();
    const engine = await create(held);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: squareWorld(engine),
    });
    expect(() => engine.renderFrame()).not.toThrow();
    const frame = engine.raster.viewFrames.get(view)!;
    expect(frame.cull?.active ?? false).toBe(false);
    expect(engine.kernelsWaiting(view)).toBe(false);
    expect(held.asked).not.toContain("cull.cullRecordsOccluded");

    workers.answer();
    await settle();
    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(frame.cull?.active).toBe(true);
  });

  it("holds a blended batch out of every pass, as not ready, until the translucent passes' kernels are made", async () => {
    const held = heldDevice();
    // The translucent surface pipelines are made: only the kernels wait.
    const engine = await create(
      held,
      (label) => label === "translucent.sort" || label.startsWith("composite."),
    );
    engine.ctx.pipelines.startLater();
    const world = squareWorld(engine);
    const glass = world.materialWithFlags(
      world.addMaterial({}),
      MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
    );
    world.addDraw({
      mesh: world.addMesh(square),
      origin: new Float64Array([4, 0, 0]),
      material: glass,
    });
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world,
    });
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(world.ready()).toBe(false);
    expect(engine.raster.viewFrames.get(view)!.translucent).toBe(false);

    held.releaseAll();
    await engine.ctx.pipelines.laterSettled();
    await settle();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(world.ready()).toBe(true);
    expect(engine.kernelsWaiting(view)).toBe(false);
  });

  it.each([
    ["made", false],
    ["failed", true],
  ])(
    "holds a patch draw undiced, as not ready, until the dice's kernels are %s",
    async (_name, fails) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const held = heldDevice();
      // The patch draws' surface pipelines are made: only the dice waits.
      const engine = await create(held, (label) => label.startsWith("dice."));
      engine.ctx.pipelines.startLater();
      const world = engine.createWorld({
        maxDraws: 64,
        vertexBytes: 1 << 20,
        indexBytes: 1 << 20,
      });
      const brep = world.addBrep(boxBrep());
      engine.addView({ target: new OffscreenTarget(64, 48), world });
      await settle();
      expect(() => engine.renderFrame()).not.toThrow();
      const draw = world.raster.patchDraws.get(brep.patches!.index)!;
      expect(draw.diced).toBe(false);
      expect(world.ready()).toBe(false);

      if (fails) {
        held.fail((label) => label === "dice.patches");
      }
      held.releaseAll();
      await engine.ctx.pipelines.laterSettled();
      await settle();
      for (let tick = 0; tick < 2; tick++) {
        expect(() => engine.renderFrame()).not.toThrow();
      }
      // Made: diced and drawn. Failed: never diced, and not waited for
      // (the engine's errors have it, once).
      expect(draw.diced).toBe(!fails);
      expect(world.ready()).toBe(true);
      expect(engine.errors.filter((e) => e.kind === "pipeline")).toHaveLength(
        fails ? 1 : 0,
      );
    },
  );

  it("fails a pick once the pick kernels failed: reported once as a pipeline, once as the pick, and the queue drains", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      const engine = await create(held);
      const view = engine.addView({
        target: new OffscreenTarget(64, 48),
        world: squareWorld(engine),
      });
      engine.renderFrame();
      let outcome: unknown = "pending";
      void view.pick(10, 10).then((value) => (outcome = value));
      engine.renderFrame();
      held.fail((label) => label === "pickDomain.gather");
      held.release(
        (label) => label === "pick" || label.startsWith("pickDomain."),
      );
      await settle();
      engine.renderFrame();
      await settle();
      expect(outcome).toBeUndefined();
      expect(engine.errors.filter((e) => e.kind === "pipeline")).toHaveLength(
        1,
      );
      const picks = engine.errors.filter((e) => e.kind === "pick");
      expect(picks).toHaveLength(1);
      // Failed at the device, without reading a kernel.
      expect(picks[0]!.message).toContain("pick kernels failed to compile");
      // Drained: nothing more wants a tick for it.
      expect(engine.pickService.pending).toBe(0);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("holds a pick until the pick kernels are made, starting them at once, then answers it", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: squareWorld(engine),
    });
    engine.renderFrame();
    let settled = false;
    void view.pick(10, 10).finally(() => (settled = true));
    for (let tick = 0; tick < 3; tick++) {
      expect(() => engine.renderFrame()).not.toThrow();
    }
    await settle();
    // Not handed to the device, so not failed: it waits in its queue.
    expect(settled).toBe(false);
    expect(held.held()).toContain("pickDomain.gather");
    expect(held.asked).not.toContain("raycast");

    held.release(
      (label) => label === "pick" || label.startsWith("pickDomain."),
    );
    await settle();
    engine.renderFrame();
    await settle();
    expect(settled).toBe(true);
    expect(engine.errors.filter((e) => e.kind === "pick")).toEqual([]);
  });

  it("holds a ray cast until the ray kernels are made, then casts", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const world = squareWorld(engine);
    let answered = false;
    const cast = world
      .castRays([
        {
          origin: new Float64Array([0, 0, 5]),
          direction: new Float64Array([0, 0, -1]),
          maxDistance: 10,
        },
      ])
      .then((hits) => {
        answered = true;
        return hits;
      });
    await settle();
    expect(answered).toBe(false);
    expect(held.held()).toEqual(
      expect.arrayContaining(["raycast", "raycast.feature"]),
    );
    held.release((label) => label.startsWith("raycast"));
    const hits = await cast;
    expect(hits).toHaveLength(1);
  });

  it("after a kernel fails: reports it once, keeps its feature off for good with no gap, fails a ray cast, and the ticks go on", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      const engine = await create(held);
      const world = squareWorld(engine);
      const view = engine.addView({
        target: new OffscreenTarget(64, 48),
        world,
        ambientOcclusion: true,
      });
      engine.ctx.pipelines.startLater();
      await settle();
      held.fail((label) => label === "ao.trace" || label === "raycast");
      held.releaseAll();
      await engine.ctx.pipelines.laterSettled();
      await settle();
      const reported = engine.errors.filter((e) => e.kind === "pipeline");
      expect(reported).toHaveLength(2);
      expect(reported.map((e) => e.message).join("\n")).toContain(
        "ambientOcclusion stays off",
      );
      expect(reported.map((e) => e.message).join("\n")).toContain(
        "rays stays off",
      );
      expect(() => engine.ctx.pipelines.aoTrace).toThrow(
        /aoTrace pipeline failed/,
      );
      for (let tick = 0; tick < 3; tick++) {
        expect(() => engine.renderFrame()).not.toThrow();
        expect(engine.raster.viewFrames.get(view)!.ambient).toBe(false);
        expect(engine.kernelsWaiting(view)).toBe(false);
      }
      expect(world.ready()).toBe(true);
      // Turned off and on again after the failure: no gap, nothing read.
      view.ambientOcclusion = false;
      expect(() => engine.renderFrame()).not.toThrow();
      view.ambientOcclusion = true;
      expect(() => engine.renderFrame()).not.toThrow();
      expect(engine.kernelsWaiting(view)).toBe(false);
      await expect(
        world.castRays([
          {
            origin: new Float64Array([0, 0, 5]),
            direction: new Float64Array([0, 0, -1]),
            maxDistance: 10,
          },
        ]),
      ).rejects.toThrow(/rays kernels failed/);
      await settle();
      // Reported once, however many ticks went without it.
      expect(engine.errors.filter((e) => e.kind === "pipeline")).toHaveLength(
        2,
      );
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  const oneRay = [
    {
      origin: new Float64Array([0, 0, 5]),
      direction: new Float64Array([0, 0, -1]),
      maxDistance: 10,
    },
  ];

  it("rejects a ray cast, and fails a pick, once the device is lost, whether the kernels were being compiled or never asked for", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const held = heldDevice();
      const engine = await create(held);
      const world = squareWorld(engine);
      // Waiting on a compile the held device never settles.
      const waiting = world.castRays(oneRay);
      const rejected = expect(waiting).rejects.toThrow(/rays kernels failed/);
      await settle();
      // The engine asks for a replacement device of its own.
      installFakeNavigator(heldDevice().device, personas["m2-chrome"]);
      held.lose("gone");
      await rejected;
      // A cast after the loss, its compile never begun: no wait forever.
      await expect(world.castRays(oneRay)).rejects.toThrow(
        /rays kernels failed/,
      );
      expect(engine.ctx.pipelines.featureState("picks", () => {}, false)).toBe(
        "failed",
      );
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("rejects a ray cast whose world is destroyed while it waits for the kernels", async () => {
    const held = heldDevice();
    const engine = await create(held);
    const world = squareWorld(engine);
    const cast = world.castRays(oneRay).then(
      (hits) => ({ hits }),
      (error: unknown) => ({ error }),
    );
    await settle();
    world.destroy();
    held.releaseAll();
    const outcome = await cast;
    // It rejects with an AbortError (CS-1469, CS-1865), not no hits.
    expect("error" in outcome ? (outcome.error as Error).name : "").toBe(
      "AbortError",
    );
  });
});
