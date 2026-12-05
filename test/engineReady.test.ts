// Waiting for a view's first right frame (`Engine.whenReady`, provisional): the
// shader cache says when a pipeline is still to come, the world says when its
// draws had none of those and were diced, and the wait follows the frames.
import { describe, expect, it, vi } from "vitest";
import { installGpuGlobals } from "./fakeGpu.ts";
import { whenReady } from "../packages/core/src/scene/engineReady.ts";
import {
  drawsReady,
  type ReadyWorld,
} from "../packages/core/src/scene/world/ready.ts";
import { withPatchDisplay } from "../packages/core/src/scene/world/patches.ts";
import {
  PATCH_ISO_SHIFT,
  RecordFlags,
} from "../packages/core/src/render/layout.ts";
import type { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import type { RouteVariant } from "../packages/core/src/scene/routeVariant.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type {
  Batch,
  DrawHandle,
} from "../packages/core/src/scene/world/types.ts";

// The cache reaches the engine's pipeline keys, which read WebGPU's flags.
installGpuGlobals();
const { ShaderCache } =
  await import("../packages/core/src/scene/ShaderCache.ts");

const shader = (code: string) => ({ code }) as unknown as CustomShader;
const pipeline = {} as GPURenderPipeline;
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("ShaderCache.pending", () => {
  // A world records again whenever it is told (`World.shaderReady`): it asks
  // for the pipeline again, which is what starts the making once compiled.
  const asking = (cache: InstanceType<typeof ShaderCache>, s: CustomShader) => {
    const told: string[] = [];
    const ask = (): GPURenderPipeline | undefined => {
      told.push("asked");
      return cache.pipeline(s, "opaque", () => void setTimeout(ask, 0));
    };
    return { ask, told };
  };

  it("is true from the first ask until the pipeline is made", async () => {
    let made: (() => void) | undefined;
    const cache = new ShaderCache(
      async () => () =>
        new Promise<GPURenderPipeline>((resolve) => {
          made = () => resolve(pipeline);
        }),
    );
    const s = shader("a");
    const { ask } = asking(cache, s);
    expect(cache.pending(s, "opaque")).toBe(false);
    expect(ask()).toBeUndefined();
    expect(cache.pending(s, "opaque")).toBe(true);
    for (let i = 0; i < 3 && !made; i++) {
      await flush();
    }
    made!();
    await flush();
    expect(cache.pending(s, "opaque")).toBe(false);
    expect(ask()).toBe(pipeline);
  });

  it("ends when the pipeline fails, and tells the worlds to record again", async () => {
    const cache = new ShaderCache(
      async () => () => Promise.reject(new Error("no pipeline")),
      { report: () => undefined } as never,
    );
    const s = shader("b");
    const { ask, told } = asking(cache, s);
    ask();
    for (let i = 0; i < 5; i++) {
      await flush();
    }
    expect(cache.pending(s, "opaque")).toBe(false);
    // Asked again when the shader compiled (which made the pipeline), and again when it failed.
    expect(told.length).toBeGreaterThanOrEqual(3);
  });

  it("ends when the shader fails to compile, and tells the worlds", async () => {
    const cache = new ShaderCache(() => Promise.reject(new Error("bad wgsl")), {
      report: () => undefined,
    } as never);
    const s = shader("c");
    let ready = 0;
    cache.pipeline(s, "opaque", () => ready++);
    expect(cache.pending(s, "opaque")).toBe(true);
    await flush();
    expect(cache.pending(s, "opaque")).toBe(false);
    expect(ready).toBe(1);
  });
});

describe("ShaderCache over a compiled route", () => {
  const route = { key: "route-a" } as unknown as RouteVariant;
  type Key = Parameters<InstanceType<typeof ShaderCache>["pipeline"]>[1];
  // A world asks for its pipelines again whenever it is told (`World.shaderReady`).
  const asks = (cache: InstanceType<typeof ShaderCache>, keys: Key[]) => {
    const ask = () => {
      for (const key of keys) {
        cache.pipeline(undefined, key, () => void setTimeout(ask, 0), route);
      }
    };
    return ask;
  };
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await flush();
    }
  };

  it("makes the route's pipelines one at a time, in the order asked", async () => {
    const started: string[] = [];
    const finish = new Map<string, () => void>();
    const cache = new ShaderCache(
      async () => (key) =>
        new Promise<GPURenderPipeline>((resolve) => {
          started.push(key);
          finish.set(key, () => resolve(pipeline));
        }),
    );
    asks(cache, ["opaque", "opaqueDoubleSided", "depth"])();
    await settle();
    expect(started).toEqual(["opaque"]);
    finish.get("opaque")!();
    await settle();
    expect(started).toEqual(["opaque", "opaqueDoubleSided"]);
    expect(cache.pending(undefined, "opaque", route)).toBe(false);
    expect(cache.pending(undefined, "depth", route)).toBe(true);
    finish.get("opaqueDoubleSided")!();
    await settle();
    finish.get("depth")!();
    await settle();
    expect(started).toEqual(["opaque", "opaqueDoubleSided", "depth"]);
    expect(cache.pending(undefined, "depth", route)).toBe(false);
  });

  it("goes on after a pipeline fails", async () => {
    const cache = new ShaderCache(
      async () => (key) =>
        key === "opaque"
          ? Promise.reject(new Error("no pipeline"))
          : Promise.resolve(pipeline),
      { report: () => undefined } as never,
    );
    asks(cache, ["opaque", "depth"])();
    await settle();
    expect(cache.pending(undefined, "opaque", route)).toBe(false);
    expect(cache.pipeline(undefined, "depth", () => undefined, route)).toBe(
      pipeline,
    );
  });
});

const batch = (shown = 1) => ({ shown }) as unknown as Batch;
const handle = (index: number) => ({ index }) as unknown as DrawHandle;

function worldOf(options: {
  bundle?: boolean;
  gaps?: Record<string, Batch[]>;
  patchDraws?: Array<{ batch: Batch; diced: boolean }>;
  drawBatches?: Batch[];
  /** Batches' engine pipeline states (CS-1711, CS-1720). */
  states?: Array<[Batch, "made" | "waiting" | "failed"]>;
}): ReadyWorld {
  return {
    raster: {
      bundle: options.bundle === false ? undefined : ({} as GPURenderBundle),
      patchDraws: new Map(
        (options.patchDraws ?? []).map((draw, i) => [i, draw] as const),
      ),
      pipelineGaps: new Map(
        Object.entries(options.gaps ?? {}).map(
          ([kind, batches]) => [kind, new Set(batches)] as const,
        ),
      ),
      pipelineStates: new Map(options.states ?? []),
    },
    draws: { drawBatches: options.drawBatches ?? [] },
  } as unknown as ReadyWorld;
}

describe("drawsReady", () => {
  const a = batch();
  const b = batch();

  it("waits for the world's first bundle", () => {
    expect(drawsReady(worldOf({ bundle: false }))).toBe(false);
    expect(drawsReady(worldOf({}))).toBe(true);
  });

  it("waits while any bundle drew a batch with a stand-in", () => {
    const world = worldOf({ gaps: { "shadow+clip": [a] } });
    expect(drawsReady(world)).toBe(false);
  });

  it("looks at the named draws only", () => {
    const world = worldOf({ gaps: { opaque: [a] }, drawBatches: [a, b] });
    expect(drawsReady(world, [handle(0)])).toBe(false);
    expect(drawsReady(world, [handle(1)])).toBe(true);
  });

  it("waits for a shown patch draw to be diced once", () => {
    const undiced = { batch: a, diced: false };
    expect(drawsReady(worldOf({ patchDraws: [undiced] }))).toBe(false);
    expect(
      drawsReady(worldOf({ patchDraws: [{ batch: a, diced: true }] })),
    ).toBe(true);
    // One whose pipelines or dice kernels failed is never diced, and not
    // waited for (CS-1720).
    expect(
      drawsReady(worldOf({ patchDraws: [undiced], states: [[a, "failed"]] })),
    ).toBe(true);
    // A draw no view shows is not diced, and not waited for.
    expect(
      drawsReady(worldOf({ patchDraws: [{ batch: batch(0), diced: false }] })),
    ).toBe(true);
  });
});

describe("whenReady", () => {
  const views_: View[] = [];
  function fake() {
    const listeners = new Set<(now: number) => void>();
    const errors: string[] = [];
    const removals = new Set<() => void>();
    const engine = {
      stats: { framesRendered: 0 },
      /** The views the engine has (`removeView` takes one out). */
      views: views_,
      renders: 0,
      /** A feature the view showed waited for its kernels (CS-1720). */
      waiting: false,
      kernelsWaiting() {
        return this.waiting;
      },
      onAfterTick(listener: (now: number) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onViewRemoved(_view: View, end: () => void) {
        removals.add(end);
        return () => removals.delete(end);
      },
      /** The engine's revisions: a whenReady's frame is its "ready" one. */
      scene: {
        revisions: {
          bump(name: string) {
            if (name === "ready") {
              engine.renders++;
            }
          },
        },
      },
      reportError(_kind: string, message: string) {
        errors.push(message);
      },
    };
    const frame = () => {
      engine.stats.framesRendered++;
      for (const listener of [...listeners]) {
        listener(0);
      }
    };
    return { engine, listeners, errors, frame, removals };
  }
  /** A view on a world that ends its contained children as `World.destroy` does. */
  function fakeWorld(ready: () => boolean) {
    const contained = new Set<{ dispose(): void }>();
    const world = {
      destroyed: false,
      ready,
      contained,
      contain(child: { dispose(): void }) {
        contained.add(child);
        return () => contained.delete(child);
      },
      destroy() {
        world.destroyed = true;
        for (const child of [...contained]) {
          child.dispose();
        }
      },
    };
    return world;
  }
  const viewOf = (
    ready: () => boolean,
    world: ReturnType<typeof fakeWorld> = fakeWorld(ready),
  ) => {
    const view = { world } as unknown as View;
    views_.push(view);
    return view;
  };

  it("resolves after a frame that finds everything ready, asking for frames until then", async () => {
    const { engine, listeners, frame } = fake();
    let ready = false;
    let done = false;
    const waiting = whenReady(
      engine as never,
      viewOf(() => ready),
    ).then(() => {
      done = true;
    });
    expect(engine.renders).toBe(1);
    frame();
    await flush();
    expect(done).toBe(false);
    expect(engine.renders).toBe(2);
    ready = true;
    frame();
    await waiting;
    expect(done).toBe(true);
    expect(listeners.size).toBe(0);
  });

  it("waits while the view went without a feature whose kernels compile, however ready the world is", async () => {
    const { engine, frame } = fake();
    engine.waiting = true;
    let done = false;
    const waiting = whenReady(
      engine as never,
      viewOf(() => true),
    ).then(() => {
      done = true;
    });
    frame();
    await flush();
    expect(done).toBe(false);
    engine.waiting = false;
    frame();
    await waiting;
    expect(done).toBe(true);
  });

  it("wants a frame rendered since the call, however ready the world looks", async () => {
    const { engine, listeners } = fake();
    let done = false;
    const waiting = whenReady(
      engine as never,
      viewOf(() => true),
    ).then(() => {
      done = true;
    });
    // A tick that rendered nothing since the call (the frame count is the same).
    for (const listener of [...listeners]) {
      listener(0);
    }
    await flush();
    expect(done).toBe(false);
    engine.stats.framesRendered++;
    for (const listener of [...listeners]) {
      listener(0);
    }
    await waiting;
    expect(done).toBe(true);
  });

  it("passes its draws to the world", async () => {
    const { engine, frame } = fake();
    const draws = [handle(3)];
    let seen: unknown;
    const world = fakeWorld(() => true);
    (world as { ready: (d?: unknown) => boolean }).ready = (d) => {
      seen = d;
      return true;
    };
    const view = viewOf(() => true, world);
    const waiting = whenReady(engine as never, view, { draws });
    frame();
    await waiting;
    expect(seen).toBe(draws);
  });

  /** Whether a promise rejected with an `AbortError`, as a destroy gives. */
  const abortOf = (promise: Promise<void>) =>
    promise.then(
      () => "resolved",
      (error: unknown) => (error as { name?: string }).name,
    );

  it("rejects with an AbortError when the view's world ends (as the engine's destroy ends it), and leaves no listener or timer", async () => {
    vi.useFakeTimers();
    try {
      const { engine, listeners } = fake();
      const controller = new AbortController();
      const world = fakeWorld(() => false);
      const waiting = abortOf(
        whenReady(
          engine as never,
          viewOf(() => false, world),
          { signal: controller.signal, timeoutMs: 60_000 },
        ),
      );
      expect(listeners.size).toBe(1);
      expect(vi.getTimerCount()).toBe(1);
      world.destroy();
      expect(await waiting).toBe("AbortError");
      expect(listeners.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      // The signal's own abort no longer reaches it.
      controller.abort(new Error("late"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects with an AbortError the moment the view's world is destroyed, without a frame, and when it already is", async () => {
    const { engine, listeners } = fake();
    const world = fakeWorld(() => false);
    const waiting = abortOf(
      whenReady(
        engine as never,
        viewOf(() => false, world),
      ),
    );
    world.destroy();
    expect(await waiting).toBe("AbortError");
    expect(listeners.size).toBe(0);
    expect(world.contained.size).toBe(0);
    expect(
      await abortOf(
        whenReady(
          engine as never,
          viewOf(() => false, world),
        ),
      ),
    ).toBe("AbortError");
    expect(listeners.size).toBe(0);
  });

  it("rejects with an AbortError at the next frame after the view is removed", async () => {
    const { engine, listeners, frame } = fake();
    const view = viewOf(() => false);
    const waiting = abortOf(whenReady(engine as never, view));
    views_.splice(views_.indexOf(view), 1);
    frame();
    expect(await waiting).toBe("AbortError");
    expect(listeners.size).toBe(0);
    expect(
      (view.world as unknown as { contained: Set<unknown> }).contained.size,
    ).toBe(0);
  });

  it("takes itself out of the world's children once it resolves", async () => {
    const { engine, frame } = fake();
    const view = viewOf(() => true);
    const waiting = whenReady(engine as never, view);
    const contained = (view.world as unknown as { contained: Set<unknown> })
      .contained;
    expect(contained.size).toBe(1);
    frame();
    await waiting;
    expect(contained.size).toBe(0);
  });

  it("rejects when aborted, and resolves with a report after its timeout", async () => {
    const { engine, listeners, errors } = fake();
    const controller = new AbortController();
    const aborted = whenReady(
      engine as never,
      viewOf(() => false),
      { signal: controller.signal },
    );
    controller.abort(new Error("left"));
    await expect(aborted).rejects.toThrow("left");
    expect(listeners.size).toBe(0);
    await whenReady(
      engine as never,
      viewOf(() => false),
      { timeoutMs: 5 },
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("not ready after 5 ms");
    expect(listeners.size).toBe(0);
  });
});

describe("withPatchDisplay", () => {
  it("sets the display bits and keeps the draw's other flags", () => {
    const flags = RecordFlags.patches | RecordFlags.notGround;
    const shown = withPatchDisplay(flags, {
      wire: true,
      iso: 6,
      flat: true,
      linesOnly: true,
    });
    expect(shown & flags).toBe(flags);
    expect(shown & RecordFlags.patchWire).toBeTruthy();
    expect(shown & RecordFlags.patchFlat).toBeTruthy();
    expect(shown & RecordFlags.patchLinesOnly).toBeTruthy();
    expect(shown & RecordFlags.patchIso).toBeTruthy();
    expect((shown >>> PATCH_ISO_SHIFT) & 255).toBe(6);
  });

  it("clears what is omitted, and reads an iso boolean as 8 divisions", () => {
    const on = withPatchDisplay(RecordFlags.patches, { iso: true, wire: true });
    expect((on >>> PATCH_ISO_SHIFT) & 255).toBe(8);
    const off = withPatchDisplay(on, {});
    expect(off).toBe(RecordFlags.patches);
    // One division is no lines.
    expect(withPatchDisplay(0, { iso: 1 })).toBe(0);
  });

  it("refuses a count that doesn't fit", () => {
    expect(() => withPatchDisplay(0, { iso: 300 })).toThrow(RangeError);
    expect(() => withPatchDisplay(0, { iso: -2 })).toThrow(RangeError);
  });
});
