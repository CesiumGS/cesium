// Every pick settles, through the pick query service (CS-1607,
// docs/design/pick-query-service.md, "What each step's tests show", step 2):
// fault injection on the fake GPU (test/fakeGpu.ts), each pick settling
// exactly once within a stated number of ticks. The tests answer each pick
// pass's readback themselves, as the GPU would, and choose when (and
// whether) its map succeeds.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  MAX_PENDING_PICKS,
  PICKS_PER_TICK,
  type PickOutcome,
} from "../packages/core/src/scene/query/picks/pickService.ts";
import { PICK_PASS_BYTES } from "../packages/core/src/render/layout.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;

/** How a pick pass's readback behaves: maps (to a hit or the sky), rejects, throws on read, or waits. */
type Behavior =
  | { kind: "hit" }
  | { kind: "reject"; error: unknown }
  | { kind: "throw-on-read" }
  | { kind: "throw-on-map" }
  | { kind: "wait" };

let engine: Engine;
let world: World;
let view: View;
let word: number;
let behavior: Behavior;
/** Each pick pass's readback, in order, with its controls. */
let readbacks: Array<{
  buffer: GPUBuffer;
  destroyed: number;
  map: () => void;
  reject: (error: unknown) => void;
  /** The window pass's readback and buffers, when it ran. */
  domain: Engine["raster"]["picks"][number]["domain"];
}>;

/** Answers each pick pass as the test's `behavior` says. */
function answerPicks(): void {
  const picks = engine.raster.picks;
  picks.push = (...items) => {
    for (const item of items) {
      const words = new Uint32Array(4);
      words[0] = word;
      new Float32Array(words.buffer)[1] = Math.fround(view.camera.near / 50);
      let map!: () => void;
      let reject!: (error: unknown) => void;
      const mapped = new Promise<undefined>((ok, no) => {
        map = () => ok(undefined);
        reject = no;
      });
      const entry = {
        destroyed: 0,
        map,
        reject,
        buffer: undefined as unknown as GPUBuffer,
        domain: item.domain,
      };
      const now = behavior;
      entry.buffer = {
        mapAsync: () => {
          if (now.kind === "throw-on-map") {
            throw new Error("mapAsync threw on the call");
          }
          return mapped;
        },
        getMappedRange: () => {
          if (now.kind === "throw-on-read") {
            throw new Error("the mapped range is gone");
          }
          return words.buffer.slice(0);
        },
        unmap: () => {},
        destroy: () => void entry.destroyed++,
      } as unknown as GPUBuffer;
      if (now.kind === "hit" || now.kind === "throw-on-read") {
        map();
      } else if (now.kind === "reject") {
        reject(now.error);
      }
      item.readback = entry.buffer;
      readbacks.push(entry);
    }
    return Array.prototype.push.apply(picks, items);
  };
}

/** Lets mapped readbacks' callbacks run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Whether `promise` settled, once queued callbacks have run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await flush();
  return done;
}

const pickErrors = () => engine.errors.filter((e) => e.kind === "pick");

beforeEach(async () => {
  engine = await fakeEngine();
  readbacks = [];
  behavior = { kind: "hit" };
  answerPicks();
  world = engine.createWorld({ maxDraws: 16 });
  const earth = world.bodyAnchor(EARTH);
  const draw = world.addDraw({
    mesh: world.addMesh(createBox()),
    origin: Float64Array.of(R, 0, 0),
    parent: earth,
    name: "box",
  });
  for (word = 1; word < 10_000; word++) {
    if (world.slotOfWord(word)?.slot === draw.index) {
      break;
    }
  }
  view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  view.camera.position.set([R + 1000, 0, 0]);
  view.camera.direction.set([-1, 0, 0]);
  view.camera.orient(Float64Array.of(0, 0, 1));
  view.camera.version++;
  engine.renderFrame();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a pick through the pick query service", () => {
  it("resolves its hit within one tick, and its read of draw IDs ends", async () => {
    const pick = view.pick(32, 24);
    engine.renderFrame();
    expect(await settled(pick)).toBe(true);
    expect((await pick)?.name).toBe("box");
    expect(world.scene.slotHold.inFlight).toBe(0);
    expect(engine.pickService.pending).toBe(0);
  });

  it(`encodes up to ${PICKS_PER_TICK} picks of a view a tick, each with its own params`, async () => {
    const picks = Array.from({ length: PICKS_PER_TICK + 2 }, (_, i) =>
      view.pickSlot!.request("pick", 30 + i, 24),
    );
    engine.renderFrame();
    expect(readbacks).toHaveLength(PICKS_PER_TICK);
    // Written before the submission runs, so no two share one.
    expect(engine.raster.pickParams.buffers).toHaveLength(PICKS_PER_TICK);
    engine.renderFrame();
    expect(readbacks).toHaveLength(PICKS_PER_TICK + 2);
    await flush();
    const outcomes: PickOutcome<unknown>[] = await Promise.all(picks);
    expect(outcomes.map((o) => o.reason)).toEqual(
      new Array(PICKS_PER_TICK + 2).fill(undefined),
    );
    // Each was bound before it settled.
    expect(outcomes.every((o) => o.bound !== undefined)).toBe(true);
  });

  it('settles with "failed" and reports once, kind "pick", when its encode throws', async () => {
    const picks = engine.raster.picks;
    const push = picks.push;
    picks.push = () => {
      throw new Error("the pick pass couldn't be encoded");
    };
    const pick = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    picks.push = push;
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors().map((e) => e.message)).toEqual([
      "A pick failed: the pick pass couldn't be encoded",
    ]);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles with "failed" when its map rejects, its readback destroyed and not reused', async () => {
    behavior = { kind: "reject", error: new Error("the map was rejected") };
    const pick = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(readbacks[0]!.destroyed).toBe(1);
    expect(engine.raster.pickReadback).not.toContain(readbacks[0]!.buffer);
    expect(pickErrors()).toHaveLength(1);
    expect(pickErrors()[0]!.message).toContain("the map was rejected");
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles with "failed" on a lost device\'s aborted map while the engine lives', async () => {
    behavior = {
      kind: "reject",
      error: new DOMException("Device is lost.", "AbortError"),
    };
    const pick = view.pickSlot!.request("position", 32, 24);
    engine.renderFrame();
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(readbacks[0]!.destroyed).toBe(1);
    expect(pickErrors()).toHaveLength(1);
  });

  it('settles with "failed" when reading its words throws, its buffers destroyed and not reused', async () => {
    behavior = { kind: "throw-on-read" };
    const pick = view.pickSlot!.request("point", 32, 24);
    engine.renderFrame();
    // A point pick runs the window pass too: its buffers end with the read.
    const domain = readbacks[0]!.domain!;
    expect(domain).toBeDefined();
    // The fake GPU's buffers are proxies: a destroy is counted by replacing it.
    const ended = [domain.readback, ...domain.disposables].map((buffer) => {
      const count = { calls: 0 };
      buffer.destroy = () => void count.calls++;
      return count;
    });
    expect(ended.length).toBeGreaterThan(1);
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors()[0]!.message).toBe(
      "A pick failed: the mapped range is gone",
    );
    expect(readbacks[0]!.destroyed).toBe(1);
    expect(engine.raster.pickReadback).not.toContain(readbacks[0]!.buffer);
    expect(ended.map((count) => count.calls)).toEqual(ended.map(() => 1));
    expect(engine.raster.pickDomain!.readback).not.toContain(domain.readback);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles with "failed" when resolving its hit throws', async () => {
    vi.spyOn(world, "identityAt").mockImplementation(() => {
      throw new Error("no identity here");
    });
    const pick = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors()[0]!.message).toBe("A pick failed: no identity here");
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles at once with "view-removed" when its view goes mid-flight, and every pick after', async () => {
    behavior = { kind: "wait" };
    const pick = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    expect(readbacks).toHaveLength(1);
    engine.removeView(view);
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("view-removed");
    await expect(view.pick(1, 1)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect((await view.pickSlot!.request("pick", 1, 1)).reason).toBe(
      "view-removed",
    );
    // The late map is dropped, and the read it held ends then.
    expect(world.scene.slotHold.inFlight).toBe(1);
    readbacks[0]!.map();
    await flush();
    expect(world.scene.slotHold.inFlight).toBe(0);
    expect(pickErrors()).toEqual([]);
  });

  it('settles at once with "view-disabled" when its view is disabled mid-flight, and every pick after', async () => {
    behavior = { kind: "wait" };
    const flying = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    const queued = view.pickSlot!.request("pick", 30, 24);
    view.enabled = false;
    expect((await flying).reason).toBe("view-disabled");
    expect((await queued).reason).toBe("view-disabled");
    const later = view.pick(32, 24);
    expect(await settled(later)).toBe(true);
    expect(engine.pickService.wants(view)).toBe(false);
    readbacks[0]!.map();
    await flush();
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles at once with "no-world" when its view\'s world ends while it waits', async () => {
    behavior = { kind: "wait" };
    const pick = view.pickSlot!.request("pick", 32, 24);
    world.destroy();
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("no-world");
    expect((await view.pickSlot!.request("pick", 1, 1)).reason).toBe(
      "no-world",
    );
  });

  it('settles everything at once with "engine-ended" when the engine ends, reporting nothing', async () => {
    behavior = { kind: "wait" };
    const flying = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    const queued = view.pickSlot!.request("pick", 30, 24);
    engine.destroy();
    expect((await flying).reason).toBe("engine-ended");
    expect((await queued).reason).toBe("engine-ended");
    // The device's end aborts the map.
    readbacks[0]!.reject(new DOMException("destroyed", "AbortError"));
    await flush();
    expect(pickErrors()).toEqual([]);
    expect((await view.pickSlot!.request("pick", 1, 1)).reason).toBe(
      "engine-ended",
    );
  });

  it(`settles a pick past ${MAX_PENDING_PICKS} waiting with "busy", at once`, async () => {
    const waiting = Array.from({ length: MAX_PENDING_PICKS }, () =>
      view.pickSlot!.request("pick", 32, 24),
    );
    const over = view.pickSlot!.request("pick", 32, 24);
    expect(await settled(over)).toBe(true);
    expect((await over).reason).toBe("busy");
    // The rest are served, PICKS_PER_TICK a tick.
    for (let i = 0; i < MAX_PENDING_PICKS / PICKS_PER_TICK; i++) {
      engine.renderFrame();
    }
    await flush();
    const outcomes = await Promise.all(waiting);
    expect(outcomes.every((o) => o.reason === undefined)).toBe(true);
  });

  it('settles a picker\'s earlier request with "superseded" at once, and drops its late readback', async () => {
    behavior = { kind: "wait" };
    const picker = view.pickSlot!.picker("pick");
    const first = picker.at(32, 24);
    engine.renderFrame();
    const second = picker.at(30, 24);
    expect(await settled(first)).toBe(true);
    expect((await first).reason).toBe("superseded");
    behavior = { kind: "hit" };
    engine.renderFrame();
    readbacks[0]!.map();
    await flush();
    expect((await second).value).toMatchObject({ name: "box" });
    expect(world.scene.slotHold.inFlight).toBe(0);
    picker.dispose();
  });

  it("settles a pick on a disabled view at once, asking for no tick", async () => {
    view.enabled = false;
    const internals = engine as unknown as { needsTicks(): boolean };
    const pick = view.pickSlot!.request("pick", 32, 24);
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("view-disabled");
    expect(engine.pickService.wants(view)).toBe(false);
    expect(internals.needsTicks()).toBe(false);
  });

  it("resolves a pick with nothing under the pixel while the loop is idle, within one tick (CS-1442)", async () => {
    const internals = engine as unknown as { tick(): void };
    for (let i = 0; i < 4; i++) {
      internals.tick();
    }
    const rendered = engine.stats.framesRendered;
    word = 0; // the sky
    const pick = view.pickSlot!.request("pick", 2, 2);
    internals.tick();
    expect(await settled(pick)).toBe(true);
    expect(await pick).toMatchObject({ value: undefined, reason: "nothing" });
    expect(engine.stats.framesRendered).toBe(rendered);
  });

  it("serves an idle view's picks from its last image, without a render", async () => {
    const internals = engine as unknown as { tick(): void };
    for (let i = 0; i < 4; i++) {
      internals.tick();
    }
    const rendered = engine.stats.framesRendered;
    const picks = [view.pick(32, 24), view.pick(31, 24)];
    internals.tick();
    await flush();
    expect(engine.stats.framesRendered).toBe(rendered);
    expect((await Promise.all(picks)).map((p) => p?.name)).toEqual([
      "box",
      "box",
    ]);
  });

  it("runs an idle view's pick tick inside the deferred destroys, around its encode and submit", async () => {
    const internals = engine as unknown as { tick(): void };
    for (let i = 0; i < 4; i++) {
      internals.tick();
    }
    const order: string[] = [];
    const { destroys } = engine.ctx;
    const begin = destroys.begin.bind(destroys);
    const end = destroys.end.bind(destroys);
    vi.spyOn(destroys, "begin").mockImplementation(() => {
      order.push("begin");
      begin();
    });
    vi.spyOn(destroys, "end").mockImplementation(() => {
      order.push("end");
      end();
    });
    const encodeCull = world.encodeCull.bind(world);
    vi.spyOn(world, "encodeCull").mockImplementation((...args) => {
      order.push("encode");
      return encodeCull(...args);
    });
    const rendered = engine.stats.framesRendered;
    const pick = view.pickSlot!.request("point", 32, 24);
    internals.tick();
    await flush();
    expect((await pick).reason).toBeUndefined();
    expect(engine.stats.framesRendered).toBe(rendered);
    expect(order).toEqual(["begin", "encode", "end"]);
  });

  // CS-1607's review Minors (CS-1608 folds them in).

  it("leaves nothing of a throwing tick's picks in the renderer, and fails them", async () => {
    behavior = { kind: "wait" };
    const pick = view.pickSlot!.request("pick", 32, 24);
    const timer = engine.raster.timer as { endFrame: (e: unknown) => void };
    const endFrame = timer.endFrame;
    timer.endFrame = () => {
      throw new Error("the tick threw");
    };
    expect(() => engine.renderFrame()).toThrow("the tick threw");
    timer.endFrame = endFrame;
    // Its encoded picks aren't left for the next tick to resolve.
    expect(engine.raster.picks).toHaveLength(0);
    expect(engine.raster.queuedPicks).toHaveLength(0);
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(readbacks[0]!.destroyed).toBe(1);
    engine.renderFrame();
    expect(readbacks).toHaveLength(1);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it("fails the pick of a drawn view when the tick throws before the view's pick pass", async () => {
    behavior = { kind: "wait" };
    const pick = view.pickSlot!.request("pick", 32, 24);
    const frame = engine.raster.viewFrames.get(view)!;
    const graph = frame.graph as { execute: (e: unknown) => void };
    const execute = graph.execute;
    graph.execute = () => {
      // The view's picks are taken for its frame by now.
      expect(frame.picks).toHaveLength(1);
      throw new Error("a pass before the pick pass threw");
    };
    expect(() => engine.renderFrame()).toThrow(
      "a pass before the pick pass threw",
    );
    graph.execute = execute;
    expect(frame.picks).toHaveLength(0);
    expect(engine.raster.queuedPicks).toHaveLength(0);
    expect(engine.raster.picks).toHaveLength(0);
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it('settles with "failed" when mapping its readback throws on the call, not waiting forever', async () => {
    behavior = { kind: "throw-on-map" };
    const pick = view.pickSlot!.request("pick", 32, 24);
    expect(() => engine.renderFrame()).not.toThrow();
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors().map((e) => e.message)).toEqual([
      "A pick failed: mapAsync threw on the call",
    ]);
    expect(readbacks[0]!.destroyed).toBe(1);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it("fails the picks of a tick whose submission the GPU rejected, reading nothing a stale readback holds", async () => {
    const device = engine.ctx.device as unknown as {
      popErrorScope: () => Promise<GPUError | null>;
    };
    const popErrorScope = device.popErrorScope;
    device.popErrorScope = () =>
      Promise.resolve({ message: "invalid command buffer" } as GPUError);
    const pick = view.pickSlot!.request("pick", 32, 24);
    engine.renderFrame();
    device.popErrorScope = popErrorScope;
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors()[0]!.message).toContain("submission was rejected");
    // Its readback holds nothing this tick wrote: it ends, and isn't pooled.
    expect(readbacks[0]!.destroyed).toBe(1);
    expect(engine.raster.pickReadback).not.toContain(readbacks[0]!.buffer);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it("ends the readback and the window pass's buffers of an encode that throws", async () => {
    const made: { label: string; size: number; destroyed: number }[] = [];
    const gpu = engine.ctx.device as unknown as {
      createBuffer: (d: GPUBufferDescriptor) => GPUBuffer;
    };
    const create = gpu.createBuffer;
    gpu.createBuffer = (d) => {
      const buffer = create(d);
      const entry = { label: d.label ?? "", size: d.size, destroyed: 0 };
      (buffer as { destroy: () => void }).destroy = () =>
        void entry.destroyed++;
      made.push(entry);
      return buffer;
    };
    // The window pass has made its block's buffer when its cull throws.
    const encodeCull = world.encodeCull.bind(world);
    vi.spyOn(world, "encodeCull").mockImplementation((...args) => {
      if (made.some((b) => b.label === "pick.domain.block")) {
        throw new Error("the cull threw");
      }
      return encodeCull(...args);
    });
    const pick = view.pickSlot!.request("point", 32, 24);
    engine.renderFrame();
    gpu.createBuffer = create;
    expect(await settled(pick)).toBe(true);
    expect((await pick).reason).toBe("failed");
    expect(pickErrors()[0]!.message).toBe("A pick failed: the cull threw");
    const block = made.filter((b) => b.label === "pick.domain.block");
    const readback = made.filter(
      (b) => b.size === PICK_PASS_BYTES && b.label === "",
    );
    expect(block).toHaveLength(1);
    expect(readback).toHaveLength(1);
    expect(block[0]!.destroyed).toBe(1);
    expect(readback[0]!.destroyed).toBe(1);
    expect(world.scene.slotHold.inFlight).toBe(0);
  });
});

describe("a public pick on teardown (CS-1469, CS-1865)", () => {
  const aborted = { name: "AbortError" };

  it("resolves undefined when nothing is under the pixel", async () => {
    word = 0; // the sky
    const pick = view.pick(2, 2);
    engine.renderFrame();
    expect(await pick).toBeUndefined();
  });

  it("resolves undefined on a disabled view, which isn't teardown", async () => {
    view.enabled = false;
    expect(await view.pick(32, 24)).toBeUndefined();
  });

  it("rejects with an AbortError when its view is removed mid-flight, and for every pick after", async () => {
    behavior = { kind: "wait" };
    const pick = view.pick(32, 24);
    const position = view.pickPosition(32, 24);
    engine.renderFrame();
    const queued = view.pickPoint(30, 24);
    engine.removeView(view);
    await expect(pick).rejects.toMatchObject(aborted);
    await expect(position).rejects.toMatchObject(aborted);
    await expect(queued).rejects.toMatchObject(aborted);
    await expect(view.pick(1, 1)).rejects.toMatchObject(aborted);
  });

  it("rejects with an AbortError when its view's world is destroyed while it waits, and after", async () => {
    behavior = { kind: "wait" };
    const pick = view.pick(32, 24);
    world.destroy();
    await expect(pick).rejects.toMatchObject(aborted);
    await expect(view.pick(1, 1)).rejects.toMatchObject(aborted);
  });

  it("rejects with an AbortError when the engine is destroyed, in flight, queued and after", async () => {
    behavior = { kind: "wait" };
    const flying = view.pick(32, 24);
    engine.renderFrame();
    const queued = view.pick(30, 24);
    engine.destroy();
    await expect(flying).rejects.toMatchObject(aborted);
    await expect(queued).rejects.toMatchObject(aborted);
    await expect(view.pick(1, 1)).rejects.toMatchObject(aborted);
  });
});
