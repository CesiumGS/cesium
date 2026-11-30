// One ID space on the CPU, and identity for the one hit (CS-1606, step 1 of
// docs/design/pick-query-service.md): the first-ID ranges reused after the
// slot hold, so the 32-bit word never wraps; reads that carry IDs (picks
// and ray casts) holding a removed draw's slot, range and record until
// they end, an aborted map included; `World.identityAt` computing one row;
// the reverse index's constant-time removal (CS-1475); and a full space
// reported once. On the fake device of test/fakeGpu.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawBackend } from "../packages/core/src/query/drawBackend.ts";
import type { RayQuery } from "../packages/core/src/query/queries.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  IdentityTable,
  type IdentityWorld,
  type StableId,
} from "../packages/core/src/scene/identity.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { FirstIds } from "../packages/core/src/scene/world/firstIds.ts";
import { SlotHold } from "../packages/core/src/scene/world/slotHold.ts";
import type {
  CastOptions,
  CastRay,
  DrawHandle,
  MeshHandle,
} from "../packages/core/src/scene/world/types.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;

/** A triangle whose vertices draw local feature 5 of a table `count` long. */
function tableMesh(world: World, count: number): MeshHandle {
  return world.addMesh({
    positions: new Float32Array([0, -1, 0, 0, 1, 0, 0, 0, 1]),
    normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
    indices: new Uint32Array([0, 1, 2]),
    featureIds: Uint32Array.of(5, 5, 5),
    featureCount: count,
  });
}

/** The word the GPU writes for `draw`'s local feature `local`. */
const wordOf = (world: World, draw: DrawHandle, local: number) =>
  world.scene.drawFeatureFirst[draw.index]! + local;

/** What a word names, as one hit. */
function hitAt(world: World, word: number) {
  const at = world.slotOfWord(word);
  return at && world.identityAt(at.slot, at.feature);
}

let engine: Engine | undefined;

afterEach(() => {
  engine?.destroy();
  engine = undefined;
  vi.restoreAllMocks();
});

describe("the first-ID ranges", () => {
  it("reuse a freed range first fit, join free neighbors and lower the mark", () => {
    const ids = new FirstIds();
    const a = ids.allocate(0, 10);
    const b = ids.allocate(1, 5);
    const c = ids.allocate(2, 7);
    expect([a, b, c]).toEqual([1, 11, 16]);
    expect(ids.highWater).toBe(23);
    expect(ids.lookup(13)).toEqual({ slot: 1, feature: 2 });
    expect(ids.lookup(0)).toBeUndefined();
    expect(ids.lookup(23)).toBeUndefined();
    ids.free(a);
    expect(ids.lookup(3)).toBeUndefined();
    // First fit: the freed range takes a smaller one, the rest stays free.
    expect(ids.allocate(3, 4)).toBe(1);
    expect(ids.allocate(4, 6)).toBe(5);
    // Freed neighbors join, and a free range at the top lowers the mark.
    ids.free(b);
    ids.free(c);
    expect(ids.highWater).toBe(11);
    expect(ids.allocate(5, 12)).toBe(11);
  });

  it("gives 0 when no range fits below the limit", () => {
    const ids = new FirstIds(11);
    expect(ids.allocate(0, 6)).toBe(1);
    expect(ids.allocate(1, 5)).toBe(0);
    expect(ids.allocate(1, 4)).toBe(7);
  });
});

describe("the slot hold", () => {
  it("releases a removal once the reads begun before it end, not those after", () => {
    const hold = new SlotHold();
    const released: string[] = [];
    hold.hold(() => released.push("none in flight"));
    expect(released).toEqual(["none in flight"]);
    const first = hold.begin();
    hold.hold(() => released.push("a"));
    const second = hold.begin();
    hold.hold(() => released.push("b"));
    first.end();
    expect(released).toEqual(["none in flight", "a"]);
    first.end(); // twice: nothing
    expect(hold.holding).toBe(1);
    second.end();
    expect(released).toEqual(["none in flight", "a", "b"]);
    expect(hold.inFlight).toBe(0);
  });
});

describe("one ID space of draw slots", () => {
  it("reuses first-ID ranges, so a long session's words never wrap (CS-1472)", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    // 2²⁶ declared rows: the old running counter passed 2³² after 64 loads.
    const count = 2 ** 26;
    const mesh = tableMesh(world, count);
    const first: number[] = [];
    for (let load = 0; load < 100; load++) {
      const draw = world.addDraw({ mesh, id: "big" });
      first.push(world.scene.drawFeatureFirst[draw.index]!);
      for (const local of [0, 5, count - 1]) {
        const hit = hitAt(world, wordOf(world, draw, local))!;
        expect(hit.draw.index).toBe(draw.index);
        expect(hit.local).toBe(local);
        expect(hit.live).toBe(true);
        expect(hit.key).toMatchObject({ content: "big", feature: local });
      }
      world.removeDraw(draw);
    }
    expect(new Set(first)).toEqual(new Set([1]));
    expect(world.scene.firstIds.highWater).toBeLessThanOrEqual(count + 1);
  });

  it("computes identity for the one hit, never its draw's table", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    const draw = world.addDraw({ mesh: tableMesh(world, 100_000), id: "t" });
    const idOf = vi.spyOn(
      IdentityTable.prototype as unknown as {
        idOf: (...args: unknown[]) => unknown;
      },
      "idOf",
    );
    const hit = hitAt(world, wordOf(world, draw, 77))!;
    expect(hit).toMatchObject({ local: 77, live: true, scope: "global" });
    expect(idOf).toHaveBeenCalledTimes(1);
    // The same row again: cached.
    expect(hitAt(world, wordOf(world, draw, 77))!.id).toBe(hit.id);
    expect(idOf).toHaveBeenCalledTimes(1);
  });

  it("names a draw removed while a read is in flight, as it was, until the read ends", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    const mesh = tableMesh(world, 10);
    const a = world.addDraw({ mesh, id: "a", name: "first" });
    const word = wordOf(world, a, 3);
    const before = hitAt(world, word)!;
    const read = world.holdIds();
    world.removeDraw(a);
    // Neither its slot nor its range is free: the new draw takes others.
    const b = world.addDraw({ mesh, id: "b" });
    expect(b.index).not.toBe(a.index);
    expect(wordOf(world, b, 0)).not.toBe(wordOf(world, a, 0));
    const held = hitAt(world, word)!;
    expect(held).toMatchObject({
      id: before.id,
      key: before.key,
      local: 3,
      live: false,
      draw: { index: a.index, generation: a.generation, name: "first" },
    });
    expect(world.identity.identify(before.id)).toBeUndefined();
    read.end();
    // Given back: the slot and range are reused, and the word names the new draw.
    const c = world.addDraw({ mesh, id: "c" });
    expect(c.index).toBe(a.index);
    expect(world.scene.drawFeatureFirst[c.index]).toBe(word - 3);
    expect(hitAt(world, word)).toMatchObject({
      live: true,
      draw: { index: c.index, generation: c.generation },
      key: { content: "c" },
    });
  });

  it("holds a ray cast's slots until its hits are identity, an aborted map included", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    const mesh = tableMesh(world, 10);
    let target = world.addDraw({ mesh, id: "a" });
    const a = target;
    const word = wordOf(world, a, 5);
    const expected = hitAt(world, word)!.id;
    let replaced: DrawHandle | undefined;
    let abort = false;
    // The cast, in flight: its draw is removed and another added, which
    // would take its slot and range without the hold; then it maps.
    const route = {
      world: {
        castRays: async (rays: readonly CastRay[], options?: CastOptions) => {
          await Promise.resolve();
          world.removeDraw(target);
          replaced = world.addDraw({ mesh, id: "b" });
          await Promise.resolve();
          if (abort) {
            throw new DOMException("the map was aborted", "AbortError");
          }
          options!.hitSlots!.push(...rays.map(() => word));
          return rays.map(() => 10);
        },
        identityAt: world.identityAt.bind(world),
        slotOfWord: world.slotOfWord.bind(world),
        holdIds: world.holdIds.bind(world),
      },
      options: {},
      key: "w",
    };
    const query: RayQuery = {
      anchor: undefined,
      seconds: 0,
      targets: ["draws"],
      rays: [{ from: [0, 0, 0], to: [100, 0, 0] }],
    };
    const answer = (await drawBackend(() => route).answer([query]))[0]![0];
    expect(answer!.hit?.id).toBe(expected);
    expect(replaced!.index).not.toBe(a.index);
    expect(world.scene.slotHold.inFlight).toBe(0);
    expect(world.scene.slotHold.holding).toBe(0);
    // Aborted: the read ends, and what it held is given back.
    target = world.addDraw({ mesh, id: "a" });
    abort = true;
    await expect(drawBackend(() => route).answer([query])).rejects.toThrow(
      /aborted/,
    );
    expect(world.scene.slotHold.inFlight).toBe(0);
    expect(world.scene.slotHold.holding).toBe(0);
  });

  it("resolves a pick whose draw was removed before its map to that draw, and releases an aborted one", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    const mesh = tableMesh(world, 10);
    const a = world.addDraw({ mesh, id: "a" });
    const word = wordOf(world, a, 5);
    const expected = hitAt(world, word)!.id;
    const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
    view.camera.position.set([R + 2, 0, 0]);
    view.camera.direction.set([-1, 0, 0]);
    view.camera.orient(Float64Array.of(0, 0, 1));
    view.camera.version++;
    // The readback's map: held for the test to run, or aborted.
    const gpu: { map?: () => void; aborted: boolean } = { aborted: false };
    const mapAsync = () =>
      gpu.aborted
        ? Promise.reject(new DOMException("destroyed", "AbortError"))
        : new Promise<void>((resolve) => (gpu.map = resolve));
    const picks = engine.raster.picks;
    const push = picks.push;
    picks.push = (...items) => {
      for (const item of items) {
        const words = new Uint32Array(4);
        words[0] = word;
        new Float32Array(words.buffer)[1] = Math.fround(view.camera.near / 2);
        item.readback = {
          mapAsync,
          getMappedRange: () => words.buffer.slice(0),
          unmap: () => {},
          destroy: () => {},
        } as unknown as GPUBuffer;
      }
      return push.apply(picks, items);
    };
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const picked = view.pick(32, 24);
    for (let i = 0; i < 3 && !gpu.map; i++) {
      engine.renderFrame();
      await settle();
    }
    expect(gpu.map).toBeDefined();
    expect(world.scene.slotHold.inFlight).toBe(1);
    // Removed between the encode and the map: held, and named as it was.
    world.removeDraw(a);
    expect(world.scene.slotHold.holding).toBe(1);
    gpu.map!();
    await settle();
    const pick = (await picked)!;
    expect(pick.id).toBe(expected);
    expect(pick.draw).toMatchObject({ index: a.index });
    expect(world.scene.slotHold.inFlight).toBe(0);
    expect(world.scene.slotHold.holding).toBe(0);
    // A map aborted (the engine destroyed first) ends its read too.
    world.addDraw({ mesh, id: "b" });
    gpu.aborted = true;
    void view.pick(32, 24);
    for (let i = 0; i < 3; i++) {
      engine.renderFrame();
      await settle();
    }
    expect(world.scene.slotHold.inFlight).toBe(0);
  });

  it("reports a full ID space once, and draws past it without pick IDs", async () => {
    engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    (world.scene as { firstIds: FirstIds }).firstIds = new FirstIds(25);
    const mesh = tableMesh(world, 10);
    const a = world.addDraw({ mesh, id: "a" });
    const b = world.addDraw({ mesh, id: "b" });
    const reported = () =>
      engine!.errors.filter((e) => /pick IDs are full/.test(e.message));
    expect(reported()).toHaveLength(0);
    const c = world.addDraw({ mesh, id: "c" });
    const d = world.addDraw({ mesh, id: "d" });
    expect(world.scene.drawFeatureFirst[c.index]).toBe(0);
    expect(world.scene.drawFeatureFirst[d.index]).toBe(0);
    expect(reported()).toHaveLength(1);
    expect(reported()[0]!.count).toBe(1);
    // Nothing collides: the draws with IDs keep theirs, and 0 names nothing.
    expect(hitAt(world, wordOf(world, a, 2))!.draw.index).toBe(a.index);
    expect(hitAt(world, wordOf(world, b, 2))!.draw.index).toBe(b.index);
    expect(world.slotOfWord(0)).toBeUndefined();
  });
});

describe("the reverse index", () => {
  it("unregisters a name drawn by thousands of draws in linear work (CS-1475)", () => {
    const K = 3000;
    const world: IdentityWorld = {
      scene: { featureTables: [], names: [] },
      itemIdentity: () => undefined,
      wordAt: () => undefined,
      report: () => {},
    };
    const ids = new IdentityTable(world);
    for (let i = 0; i < K; i++) {
      ids.register({ index: i, generation: 1 }, 1, false, undefined, "same");
    }
    ids.flush();
    const id = ids.row(0, 0)!.id;
    expect(ids.identify(id)!.draw!.index).toBe(0);
    // Work counted as the elements linear searches pass over: the old
    // index searched its list once per draw left (K²/2 in all).
    let searched = 0;
    const indexOf = Array.prototype.indexOf;
    vi.spyOn(Array.prototype, "indexOf").mockImplementation(function (
      this: unknown[],
      ...args: Parameters<typeof indexOf>
    ) {
      searched += this.length;
      return indexOf.apply(this, args);
    });
    for (let i = 0; i < K / 2; i++) {
      ids.unregister(i);
    }
    vi.restoreAllMocks();
    expect(searched).toBeLessThanOrEqual(4 * K);
    // The same ID, and the first draw left that draws it.
    expect(ids.row(K / 2, 0)!.id).toBe(id);
    expect(ids.identify(id as StableId)!.draw!.index).toBe(K / 2);
  });
});
