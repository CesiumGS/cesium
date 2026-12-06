// The ownership tree (CS-1049's design, docs/design/lifetime-and-boundary.md,
// rules 1 to 4; CS-1511): one containment primitive that the Engine, a World
// and a View use; view numbers that are cleared from every mask before
// reuse; the dependents that end with what they name; counted use that ends
// with its last user. On the fake WebGPU device with strict submits, and on
// the fake WebGL 2 context; a stubbed `fetch` serves a tileset.json.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as m4 from "../packages/core/src/math/mat4.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import type {
  QueryAnswer,
  RayQuery,
} from "../packages/core/src/query/queries.ts";
import {
  RECORD_WORDS,
  VIEW_MASK_WORD,
} from "../packages/core/src/render/layout.ts";
import {
  Container,
  CountedPool,
  NodeSlots,
  SlotKey,
} from "../packages/core/src/scene/containment.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { fakeGlFor, installFakeGl, uninstallFakeGl } from "./fakeGl.ts";
import { fakeEngine, strictSubmits } from "./fakeGpu.ts";

const made: Engine[] = [];
afterEach(() => {
  for (const engine of made.splice(0)) {
    engine.dispose();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const R = 6_378_137;
const TILESET_URL = "https://tiles.test/ownership/tileset.json";

/** Serves one tileset.json (one tile, never fetched here); anything else is a 404. */
function serveTileset(): void {
  const tileset = {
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
  vi.stubGlobal("fetch", async (input: string | URL) =>
    String(input) === TILESET_URL
      ? new Response(JSON.stringify(tileset), {
          headers: { "Content-Type": "application/json" },
        })
      : new Response("not found", { status: 404 }),
  );
}

async function engineOnWebGpu(): Promise<Engine> {
  const engine = await fakeEngine();
  engine.stop();
  made.push(engine);
  return engine;
}

function smallWorld(engine: Engine): World {
  return engine.createWorld({
    maxDraws: 16,
    maxMaterials: 4,
    vertexBytes: 1 << 16,
    indexBytes: 1 << 16,
  });
}

function addBox(world: World) {
  return world.addDraw({
    mesh: world.addMesh(createBox()),
    origin: v3.vec3(),
    model: m4.mat4(),
  });
}

function viewOf(engine: Engine, world: World): View {
  return engine.addView({ target: new OffscreenTarget(8, 8), world });
}

/** A child that records when it ends. */
function recorder(log: string[], name: string) {
  return { dispose: () => log.push(name) };
}

const ask = (q: Partial<RayQuery>): RayQuery => ({
  anchor: undefined,
  seconds: 0,
  rays: [{ from: [0, 0, 0], to: [1, 0, 0] }],
  targets: ["draws"],
  ...q,
});

const isAbort = (error: unknown) =>
  (error as { name?: unknown } | undefined)?.name === "AbortError";

describe("the containment primitive", () => {
  it("marks itself dead, then ends its children newest first, each once", () => {
    const log: string[] = [];
    const container = new Container("test");
    container.contain(recorder(log, "a"));
    const releaseB = container.contain(recorder(log, "b"));
    container.contain(recorder(log, "c"));
    releaseB(); // b's own end took it out
    container.end(new Error("ended"), () => {});
    expect(log).toEqual(["c", "a"]);
    expect(container.dead).toBe(true);
    expect(container.signal.aborted).toBe(true);
    container.end(new Error("again"), () => {});
    expect(log).toEqual(["c", "a"]);
    expect(() => container.contain(recorder(log, "d"))).toThrow(
      "contain: the test is disposed.",
    );
  });

  it("reports a child that throws and still ends the rest", () => {
    const log: string[] = [];
    const reported: unknown[] = [];
    const container = new Container("test");
    container.contain(recorder(log, "a"));
    container.contain({
      dispose: () => {
        throw new Error("child failed");
      },
    });
    container.end(new Error("ended"), (error) => reported.push(error));
    expect(log).toEqual(["a"]);
    expect(String(reported[0])).toMatch(/child failed/);
  });

  it("is a child signal of its parent's: the parent's end aborts it", () => {
    const parent = new Container("parent");
    const child = new Container("child", parent.signal);
    parent.end(new Error("ended"), () => {});
    expect(child.signal.aborted).toBe(true);
    expect(child.dead).toBe(false); // its own end is its container's to call
  });
});

describe("node slots", () => {
  it("a node's slots hold state by key and go with clear", () => {
    const slots = new NodeSlots();
    const key = new SlotKey<{ n: number }>("state");
    const other = new SlotKey<string>("other");
    const made = slots.getOrMake(key, () => ({ n: 1 }));
    expect(slots.getOrMake(key, () => ({ n: 2 }))).toBe(made);
    slots.set(other, "x");
    slots.clear();
    expect(slots.get(key)).toBeUndefined();
    expect(slots.has(other)).toBe(false);
  });
});

describe("counted use ends with the last user", () => {
  it.each([
    ["first user first", [0, 1]],
    ["second user first", [1, 0]],
  ])(
    "two users in two containers, ended %s: the resource ends once, after the last",
    (_, order) => {
      const ended: string[] = [];
      const pool = new CountedPool<string, { key: string }>(
        (key) => ({ key }),
        (value) => ended.push(value.key),
      );
      const containers = [new Container("one"), new Container("two")];
      for (const container of containers) {
        pool.acquire("target");
        container.contain({ dispose: () => pool.release("target") });
      }
      expect(pool.count("target")).toBe(2);
      containers[order[0]!]!.end(new Error("ended"), () => {});
      expect(ended).toEqual([]);
      containers[order[1]!]!.end(new Error("ended"), () => {});
      expect(ended).toEqual(["target"]);
      pool.release("target"); // nothing left to release
      expect(ended).toEqual(["target"]);
    },
  );
});

describe("the Engine as a container", () => {
  it("ends its links, views and worlds newest first, and refuses to make anything after", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const a = viewOf(engine, world);
    const b = viewOf(engine, world);
    const link = engine.link(a, b, { modes: ["mirror"] });
    const order: string[] = [];
    world.contain(recorder(order, "world's child"));
    a.container.contain(recorder(order, "a's child"));
    b.container.contain(recorder(order, "b's child"));
    engine.dispose();
    // Newest first: the link, then b, then a, then the world.
    expect(order).toEqual(["b's child", "a's child", "world's child"]);
    expect(link.disposed).toBe(true);
    expect(a.disposed && b.disposed).toBe(true);
    expect(world.destroyed).toBe(true);
    expect(engine.views).toEqual([]);
    expect(engine.worlds).toEqual([]);
    expect(engine.links).toEqual([]);
    expect(() => engine.createWorld()).toThrow(
      "Engine.createWorld: the engine is disposed.",
    );
    expect(() => viewOf(engine, world)).toThrow(/disposed/);
    expect(() => engine.setStarMap(null)).toThrow(
      "Engine.setStarMap: the engine is disposed.",
    );
    await expect(engine.setSkyPack(null)).rejects.toThrow(
      "Engine.setSkyPack: the engine is disposed.",
    );
    engine.dispose(); // a second time does nothing
    engine.destroy(); // the old name too
  });

  it("does the same on the WebGL 2 device", async () => {
    installFakeGl(fakeGlFor("webgl2-chrome"));
    try {
      const { Engine } = await import("../packages/core/src/scene/Engine.ts");
      const engine = await Engine.create({
        warnings: false,
        emulate: "webgl2-basic",
      });
      engine.stop();
      const world = engine.createWorld();
      const view = viewOf(engine, world);
      engine.dispose();
      expect(view.disposed).toBe(true);
      expect(world.destroyed).toBe(true);
      expect(() => engine.createWorld()).toThrow(/disposed/);
    } finally {
      uninstallFakeGl();
    }
  });
});

describe("the World as a container", () => {
  it("ends what it contains newest first, leaves its engine, and refuses its writers after", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const order: string[] = [];
    world.contain(recorder(order, "first"));
    world.contain(recorder(order, "second"));
    world.dispose();
    expect(order).toEqual(["second", "first"]);
    expect(engine.worlds).not.toContain(world);
    for (const write of [
      () => world.addMesh(createBox()),
      () => world.addTransform(m4.mat4()),
      () => world.addAnchor("site"),
      () => world.contain(recorder(order, "late")),
    ]) {
      expect(write).toThrow(/the world is disposed/);
    }
    engine.removeWorld(world); // already ended: nothing happens
  });

  // Every creator on a World refuses a dead one: the arguments are never
  // read, since the check comes first.
  const never = undefined as never;
  it.each<[string, (world: World) => unknown]>([
    ["addPointMesh", (w) => w.addPointMesh(4)],
    ["createTextureSet", (w) => w.createTextureSet(never)],
    ["createPointCuller", (w) => w.createPointCuller(never)],
    ["addOccluder", (w) => w.addOccluder(never, never)],
    ["createPlacementParameter", (w) => w.createPlacementParameter(0)],
    ["addFrameCompute", (w) => w.addFrameCompute(() => {})],
  ])("World.%s refuses a disposed world", async (name, create) => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    world.dispose();
    expect(() => create(world)).toThrow(
      `World.${name}: the world is disposed.`,
    );
  });

  it("a tileset refuses a disposed world", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    world.dispose();
    expect(() => engine.addEllipsoid(world)).toThrow(
      "Tileset3D: the world is disposed.",
    );
    expect(engine.tilesets).toEqual([]);
  });

  it("removeWorld refuses a world of another engine", async () => {
    const engine = await engineOnWebGpu();
    const other = await engineOnWebGpu();
    const world = smallWorld(other);
    expect(() => engine.removeWorld(world)).toThrow(
      "Engine.removeWorld: the world isn't this engine's.",
    );
    expect(() => viewOf(engine, world)).toThrow(/another engine's/);
  });

  it("a view whose world ends stays, without a world, and draws only its background (CS-1405)", async () => {
    const engine = await engineOnWebGpu();
    const device = strictSubmits(engine.gpu.device);
    const world = smallWorld(engine);
    addBox(world);
    const view = viewOf(engine, world);
    engine.renderFrame();
    view.clipMask = 0;
    engine.removeWorld(world);
    expect(engine.views).toContain(view);
    expect(view.world).toBeUndefined();
    // CS-1318's case: the next submit after the world ends is accepted.
    engine.renderFrame();
    expect(device.rejected).toEqual([]);
    // It may be given a world again; a disposed one or another engine's is refused.
    expect(() => (view.world = world)).toThrow(
      "View.world: the world is disposed.",
    );
    const next = smallWorld(engine);
    view.world = next;
    expect(view.world).toBe(next);
    engine.renderFrame();
    expect(device.rejected).toEqual([]);
  });

  it("a world disposed directly (World.dispose) while a view shows it: the next submit is accepted (CS-1318)", async () => {
    const engine = await engineOnWebGpu();
    const device = strictSubmits(engine.gpu.device);
    const world = smallWorld(engine);
    addBox(world);
    const view = viewOf(engine, world);
    engine.renderFrame();
    world.dispose();
    expect(view.world).toBeUndefined();
    engine.renderFrame();
    expect(device.rejected).toEqual([]);
  });

  it("ends its tilesets: a tileset is contained by its world", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const globe = engine.addEllipsoid(world);
    expect(engine.tilesets).toContain(globe);
    engine.removeWorld(world);
    expect(globe.isDestroyed()).toBe(true);
    expect(engine.tilesets).not.toContain(globe);
  });

  it("a tileset in no world yet is contained by its engine, and ends with it", async () => {
    serveTileset();
    const engine = await engineOnWebGpu();
    const tileset = await engine.loadTileset(TILESET_URL);
    expect(tileset.isDestroyed()).toBe(false);
    engine.dispose();
    expect(tileset.isDestroyed()).toBe(true);
  });
});

describe("the View as a container", () => {
  it("ends its waits with an AbortError, leaves its engine, and frees its number", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const view = viewOf(engine, world);
    const bit = engine.viewBit(view);
    const generation = view.viewSlot!.generation;
    const ended = vi.fn();
    engine.onViewRemoved(view, ended);
    const waiting = engine.whenReady(view).catch((error: unknown) => error);
    view.dispose();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(isAbort(await waiting)).toBe(true);
    expect(engine.views).not.toContain(view);
    expect(engine.viewBit(view)).toBe(0);
    expect(world.destroyed).toBe(false); // its world stays
    // A wait asked of a removed view ends at once.
    const late = vi.fn();
    engine.onViewRemoved(view, late);
    expect(late).toHaveBeenCalledTimes(1);
    // Its number goes to the next view, with a new generation.
    const next = viewOf(engine, world);
    expect(engine.viewBit(next)).toBe(bit);
    expect(next.viewSlot!.generation).toBe(generation + 1);
    engine.removeView(view); // already ended: nothing happens
  });

  it("removeView refuses a view of another engine", async () => {
    const engine = await engineOnWebGpu();
    const other = await engineOnWebGpu();
    const view = viewOf(other, smallWorld(other));
    expect(() => engine.removeView(view)).toThrow(
      "Engine.removeView: the view isn't this engine's.",
    );
  });

  it("a removed view's bit is cleared from every mask before another view takes its number", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const first = viewOf(engine, world);
    const keep = viewOf(engine, world);
    const bit = engine.viewBit(first);
    const draw = addBox(world);
    const all = addBox(world);
    world.setViewMask(draw, bit | engine.viewBit(keep));
    world.setViewMask(all, 0xffffffff);
    engine.removeView(first);
    const next = viewOf(engine, world);
    expect(engine.viewBit(next)).toBe(bit);
    const mask = (handle: typeof draw) =>
      world.draws.recordsU32[handle.index * RECORD_WORDS + VIEW_MASK_WORD]!;
    // The draw meant for the removed view isn't drawn in the new one.
    expect(mask(draw) & bit).toBe(0);
    expect(mask(draw) & engine.viewBit(keep)).not.toBe(0);
    // A mask of every view stays whole.
    expect(mask(all) >>> 0).toBe(0xffffffff);
  });

  it("a mask built as a complement keeps its bits: the new view is one of the views it meant", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const first = viewOf(engine, world);
    const inset = viewOf(engine, world);
    const bit = engine.viewBit(first);
    // "All but the inset's" (examples/frames-explorer/globe.ts): bits past
    // every view number handed out mark it as a complement.
    const allButInset = addBox(world);
    world.setViewMask(allButInset, ~engine.viewBit(inset) >>> 0);
    const named = addBox(world);
    world.setViewMask(named, bit | engine.viewBit(inset));
    engine.removeView(first);
    const next = viewOf(engine, world);
    expect(engine.viewBit(next)).toBe(bit);
    const mask = (handle: typeof named) =>
      world.draws.recordsU32[handle.index * RECORD_WORDS + VIEW_MASK_WORD]!;
    expect(mask(allButInset) >>> 0).toBe(~engine.viewBit(inset) >>> 0);
    expect(mask(named)).toBe(engine.viewBit(inset));
  });

  it("clears the bit from items' masks: a SceneItem's and a ContentItem's", async () => {
    serveTileset();
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const first = viewOf(engine, world);
    const keep = viewOf(engine, world);
    const bit = engine.viewBit(first);
    const named = (bit | engine.viewBit(keep)) >>> 0;
    const sceneItem = world.add(await engine.loadTileset(TILESET_URL), {
      viewMask: named,
    });
    const content = await engine.open({ url: "https://data.test/a/m.glb" });
    const contentItem = world.add(content, { viewMask: named });
    engine.removeView(first);
    const next = viewOf(engine, world);
    expect(engine.viewBit(next)).toBe(bit);
    expect(sceneItem.viewMask).toBe(engine.viewBit(keep));
    expect(contentItem.viewMask).toBe(engine.viewBit(keep));
  });
});

describe("the target pool: views acquire and release their target", () => {
  const half = (x: number) => ({ x, y: 0, width: 0.5, height: 1 });

  it.each(["first", "second"] as const)(
    "two views on one target, the %s removed first: the target's state lives until the last",
    async (which) => {
      const engine = await engineOnWebGpu();
      const device = strictSubmits(engine.gpu.device);
      const world = smallWorld(engine);
      addBox(world);
      const target = new OffscreenTarget(8, 8);
      const a = engine.addView({ target, world, viewport: half(0) });
      const b = engine.addView({ target, world, viewport: half(0.5) });
      engine.renderFrame();
      const pool = engine.raster.targets;
      expect(pool.count(target)).toBe(2);
      const state = pool.get(target)!;
      const [gone, stays] = which === "first" ? [a, b] : [b, a];
      engine.removeView(gone);
      expect(pool.count(target)).toBe(1);
      expect(pool.get(target)).toBe(state);
      engine.renderFrame();
      expect(device.rejected).toEqual([]);
      engine.removeView(stays);
      expect(pool.count(target)).toBe(0);
      expect(pool.get(target)).toBeUndefined();
      expect(state.view).toBeUndefined();
      expect(state.clearedBy).toBeUndefined();
    },
  );

  it("on demand, composites a target only when more than one enabled view draws to it", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    addBox(world);
    const target = new OffscreenTarget(8, 8);
    const a = engine.addView({ target, world, viewport: half(0) });
    const b = engine.addView({ target, world, viewport: half(0.5) });
    b.enabled = false;
    engine.renderFrame();
    const onDemand = (views: number) =>
      engine.device.render({
        tilesetsUpdated: false,
        targets: new Set([target]),
        views,
      });
    // One enabled view and one disabled on the target: it draws straight in.
    onDemand(engine.viewBit(a));
    expect(engine.raster.compositedTargets.has(target)).toBe(false);
    // Both enabled: composited.
    b.enabled = true;
    onDemand(engine.viewBit(a) | engine.viewBit(b));
    expect(engine.raster.compositedTargets.has(target)).toBe(true);
  });
});

describe("dependents end through their target's container", () => {
  it.each(["source", "target"] as const)(
    "a link ends with its %s view",
    async (which) => {
      const engine = await engineOnWebGpu();
      const world = smallWorld(engine);
      const source = viewOf(engine, world);
      const target = viewOf(engine, world);
      const link = engine.link(source, target, { modes: ["footprint"] });
      expect(target.overlays.length).toBe(1);
      engine.removeView(which === "source" ? source : target);
      expect(link.disposed).toBe(true);
      expect(engine.links).toEqual([]);
      expect(target.overlays.length).toBe(0);
      expect(() => engine.link(source, target, { modes: [] })).toThrow(
        /isn't in this engine/,
      );
    },
  );

  it.each(["view", "world", "anchor"] as const)(
    "a standing query that names a %s ends with it, reported once",
    async (names) => {
      const engine = await engineOnWebGpu();
      const world = smallWorld(engine);
      smallWorld(engine); // two worlds: a query must name one
      const view = viewOf(engine, world);
      const anchor = world.addAnchor("site");
      const query =
        names === "view"
          ? ask({ view })
          : names === "world"
            ? ask({ world })
            : ask({ anchor });
      const listener = vi.fn();
      engine.queries.standing(() => query, listener);
      const errors = () =>
        engine.errors.filter((e) => /a standing query ended/.test(e.message));
      if (names === "view") {
        engine.removeView(view);
      } else {
        engine.removeWorld(world);
      }
      expect(errors()).toHaveLength(1);
      expect(errors()[0]!.message).toMatch(
        names === "view"
          ? /its view was removed/
          : names === "world"
            ? /its world was disposed/
            : /its anchor site is in no world/,
      );
      // Later ticks say nothing more.
      engine.renderFrame();
      engine.renderFrame();
      expect(errors()).toHaveLength(1);
    },
  );

  it("the engine's end ends its standing queries", async () => {
    const engine = await engineOnWebGpu();
    const world = smallWorld(engine);
    const view = viewOf(engine, world);
    const standing = engine.queries.standing(() => ask({ view }), vi.fn());
    const dispose = vi.spyOn(standing, "dispose");
    engine.dispose();
    expect(dispose).toHaveBeenCalled();
    expect(() => engine.queries.standing(() => ask({ view }), vi.fn())).toThrow(
      /disposed/,
    );
  });
});

describe("a re-pointed view: nothing derived from the old world reaches its tick", () => {
  it("drops the clip mask and the placement parameters, and a standing query asks the new world again", async () => {
    const engine = await engineOnWebGpu();
    const device = strictSubmits(engine.gpu.device);
    const old = smallWorld(engine);
    const next = smallWorld(engine);
    addBox(old);
    const view = viewOf(engine, old);
    const parameter = old.createPlacementParameter(0);
    view.setParameter(parameter, 1);
    expect(view.hasParameterValue(parameter)).toBe(true);
    engine.queries.standing(() => ask({ view }), vi.fn());
    engine.renderFrame();
    view.world = next;
    expect(view.hasParameterValue(parameter)).toBe(false);
    expect(view.clipMask).toBe(0);
    engine.renderFrame();
    expect(device.rejected).toEqual([]);
    expect(engine.errors.filter((e) => e.kind === "resource")).toEqual([]);
  });

  it("a standing query on a re-pointed view asks the new world, though its revision is lower", async () => {
    // The frame loop runs by hand, one display refresh at a time: standing
    // queries look again after each tick of the loop.
    const frames = new Map<number, FrameRequestCallback>();
    let handles = 0;
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.set(++handles, cb);
      return handles;
    });
    vi.stubGlobal("cancelAnimationFrame", (h: number) => frames.delete(h));
    const engine = await fakeEngine();
    made.push(engine);
    engine.start();
    const old = smallWorld(engine);
    const next = smallWorld(engine);
    for (let i = 0; i < 4; i++) {
      addBox(old);
    }
    const view = viewOf(engine, old);
    const answers: QueryAnswer[] = [];
    engine.queries.standing(
      () => ask({ view }),
      (answer) => answers.push(answer),
    );
    /** Runs the loop until `n` answers have come (a GPU engine answers a tick or more late). */
    const answered = async (n: number) => {
      for (let i = 0; i < 20 && answers.length < n; i++) {
        now += 1000 / 60;
        const due = [...frames.values()];
        frames.clear();
        for (const cb of due) {
          cb(now);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(answers).toHaveLength(n);
    };
    await answered(1);
    const before = answers[0]!.revision;
    view.world = next;
    // The new world's revision is below the old one's: only the change of
    // world makes it ask again.
    await answered(2);
    expect(answers[1]!.revision).toBeLessThan(before);
  });
});
