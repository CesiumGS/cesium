// The engine's hard limits as support notices (CS-507): World capacity
// clamps, a tileset's screen-space error and caster scale raised over its
// budget, and a world's imagery slices at their ceiling or out of memory
// (docs/superpowers/plans/2026-11-13-engine-profiles.md, section 4). Each is
// recorded on `Engine.errors` as kind "support", warns once, throws under
// `strict`, and an accuracy-class one states its effect on accuracy. Node only.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EngineErrors } from "../packages/core/src/gpu/EngineErrors.ts";
import { SlicePool } from "../packages/core/src/globe/SlicePool.ts";
import {
  CASTER_SCALE_RAISED,
  IMAGERY_SLICE_CEILING,
  IMAGERY_SLICE_GROWTH,
  SCREEN_SPACE_ERROR_RAISED,
} from "../packages/core/src/profile/limits.ts";
import { SupportNotices } from "../packages/core/src/profile/notices.ts";
import type {
  Engine,
  EngineOptions,
} from "../packages/core/src/scene/Engine.ts";
import { reportLimits } from "../packages/core/src/scene/engineLimits.ts";
import { World } from "../packages/core/src/scene/World.ts";
import type { Tileset3D } from "../packages/core/src/streaming/Tileset3D.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
  type PersonaName,
} from "./fakeGpu.ts";
import { fakeWorld, holder } from "./sliceFakes.ts";

/** Notices recorded on `errors`, warned through a spied console. */
function sinkOn(options: { strict?: boolean; warnings?: boolean } = {}) {
  const errors = new EngineErrors();
  const notices = new SupportNotices(
    errors,
    options.strict ?? false,
    options.warnings ?? true,
  );
  return {
    errors,
    notices,
    support: () => errors.all.filter((e) => e.kind === "support"),
  };
}

/** Just what `reportLimits` reads of a tileset. */
function fakeTileset(): Tileset3D & {
  raise(error: number): void;
  coarsen(scale: number): void;
} {
  const policy = {
    maximumScreenSpaceError: 16,
    memoryAdjustedScreenSpaceError: 16,
  };
  return {
    state: { policy, limitNotices: 0 },
    stats: { casterScale: 1 },
    raise(error: number) {
      policy.memoryAdjustedScreenSpaceError = error;
    },
    coarsen(scale: number) {
      (
        this as unknown as { stats: { casterScale: number } }
      ).stats.casterScale = scale;
    },
  } as unknown as Tileset3D & {
    raise(error: number): void;
    coarsen(scale: number): void;
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeAll(() => installGpuGlobals());
afterEach(() => vi.restoreAllMocks());

describe("a tileset's limits", () => {
  it("reports a raised screen-space error as it starts, once while it lasts", () => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notices, support } = sinkOn();
    const tileset = fakeTileset();
    reportLimits(notices, [tileset], []);
    expect(support()).toEqual([]);
    tileset.raise(16 * 1.02);
    reportLimits(notices, [tileset], []);
    tileset.raise(20);
    reportLimits(notices, [tileset], []);
    expect(support()).toHaveLength(1);
    expect(support()[0]!.notice).toEqual(SCREEN_SPACE_ERROR_RAISED);
    expect(support()[0]!.count).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(
      /screenSpaceError limited: .* Accuracy: tiles refine less/,
    );
    // Back within budget, then over again: counted again, warned once.
    tileset.raise(16);
    reportLimits(notices, [tileset], []);
    tileset.raise(17);
    reportLimits(notices, [tileset], []);
    expect(support()[0]!.count).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("passes a tileset with no state, stats or policy, even under strict", () => {
    const { notices, support } = sinkOn({ strict: true });
    const bare = {} as unknown as Tileset3D;
    const loading = fakeTileset();
    (loading.state as { policy?: unknown }).policy = undefined;
    expect(() => reportLimits(notices, [bare, loading], [])).not.toThrow();
    expect(support()).toEqual([]);
  });

  it("reports coarsened shadow casters, with their effect on accuracy", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notices, support } = sinkOn();
    const tileset = fakeTileset();
    tileset.coarsen(2);
    reportLimits(notices, [tileset], []);
    expect(support().map((e) => e.notice)).toEqual([CASTER_SCALE_RAISED]);
    expect(support()[0]!.message).toMatch(
      /Accuracy: shadows cast by off-screen content/,
    );
  });

  it("under strict, records every limit that started, then throws the first", () => {
    const { notices, support } = sinkOn({ strict: true });
    const tileset = fakeTileset();
    tileset.raise(20);
    tileset.coarsen(4);
    expect(() => reportLimits(notices, [tileset], [])).toThrow(
      /strict: screenSpaceError limited/,
    );
    expect(support().map((e) => e.notice!.feature)).toEqual([
      "screenSpaceError",
      "shadowCasters",
    ]);
    // Still in force: not raised again.
    expect(() => reportLimits(notices, [tileset], [])).not.toThrow();
  });

  it("keeps the console quiet with warnings off, and still records", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notices, support } = sinkOn({ warnings: false });
    const tileset = fakeTileset();
    tileset.raise(20);
    reportLimits(notices, [tileset], []);
    expect(warned).not.toHaveBeenCalled();
    expect(support()).toHaveLength(1);
  });
});

describe("a world's imagery slices", () => {
  it("report a need past the ceiling as it starts", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notices, support } = sinkOn();
    const world = fakeWorld();
    const h = holder(fakeDevice({}), world, 64);
    // The device's maxTextureArrayLayers, or a record's 4,095.
    const ceiling = SlicePool.usage(world)!.ceiling;
    h.needed = ceiling;
    reportLimits(notices, [], [world]);
    expect(support()).toEqual([]);
    h.needed = ceiling + 1;
    reportLimits(notices, [], [world]);
    reportLimits(notices, [], [world]);
    expect(support().map((e) => [e.notice, e.count])).toEqual([
      [IMAGERY_SLICE_CEILING, 1],
    ]);
    expect(support()[0]!.message).toMatch(/Accuracy: imagery resolution/);
    h.leave();
  });

  it("report growth stopped out of GPU memory", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const device = fakeDevice({});
    (device as { popErrorScope: unknown }).popErrorScope = () =>
      Promise.resolve({ message: "out of memory" });
    const { notices, support } = sinkOn();
    const world = fakeWorld();
    const h = holder(device, world, 64);
    h.pool.demand(h, 100);
    await new Promise((resolve) => setImmediate(resolve));
    expect(SlicePool.usage(world)!.warning).toMatch(/out of GPU memory/);
    reportLimits(notices, [], [world]);
    expect(support().map((e) => e.notice)).toEqual([IMAGERY_SLICE_GROWTH]);
    h.leave();
  });
});

/** An engine on persona `name` (Node, a fake device). */
async function engineOn(
  name: PersonaName,
  options: EngineOptions = {},
): Promise<Engine> {
  installGpuGlobals();
  installFakeNavigator(fakeDevice(personas[name].limits), personas[name]);
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create(options);
  engine.stop();
  return engine;
}

describe("an engine's limits", () => {
  let made: Engine[] = [];
  afterEach(() => {
    made.forEach((engine) => engine.destroy());
    made = [];
  });
  const on = async (options: EngineOptions = {}) => {
    const engine = await engineOn("m2-chrome", options);
    made.push(engine);
    return engine;
  };
  const support = (engine: Engine) =>
    engine.errors.filter((e) => e.kind === "support");

  it("reports a World capacity asked for and clamped, not a default", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const engine = await on();
    const before = support(engine).length;
    const plain = engine.createWorld();
    expect(support(engine)).toHaveLength(before);
    const asked = 1 << 30;
    const world = engine.createWorld({ maxDraws: asked });
    expect(world.maxDraws).toBeLessThan(asked);
    const notice = support(engine).at(-1)!.notice!;
    expect(notice).toMatchObject({
      kind: "limited",
      feature: "world.maxDraws",
      asked: String(asked),
      given: String(world.maxDraws),
      rule: "world.storageBinding",
    });
    // The same again: counted, warned once.
    engine.createWorld({ maxDraws: asked });
    expect(support(engine).at(-1)!.count).toBe(2);
    expect(
      warned.mock.calls.filter((c) => String(c[0]).includes("world.maxDraws")),
    ).toHaveLength(1);
    expect(plain.maxDraws).toBe(1 << 18);
  });

  it("under strict, makes no world whose capacity was clamped", async () => {
    const engine = await on({ strict: true });
    const worlds = engine.worlds.length;
    const destroy = vi.spyOn(World.prototype, "destroy");
    expect(() => engine.createWorld({ maxMaterials: 1 << 30 })).toThrow(
      /strict: world.maxMaterials limited/,
    );
    // Its GPU resources are freed with it.
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(engine.worlds).toHaveLength(worlds);
    expect(support(engine).at(-1)!.notice!.feature).toBe("world.maxMaterials");
  });

  it("checks the imagery slices each frame", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const engine = await on();
    const world: World = engine.createWorld();
    const h = new (await import("./sliceFakes.ts")).Holder();
    h.pool = SlicePool.acquire(
      world.mirror.imagery,
      world,
      256,
      64,
      h,
      world.mirror.imagery.maxLayers,
    );
    h.needed = SlicePool.usage(world)!.ceiling + 1;
    engine.renderFrame();
    expect(support(engine).at(-1)!.notice).toEqual(IMAGERY_SLICE_CEILING);
    h.leave();
  });
});
