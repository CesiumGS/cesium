import { beforeAll, describe, expect, it } from "vitest";
import {
  BASE_BINDING_LIMITS,
  type StageName,
} from "../packages/core/src/gpu/limits.ts";
import {
  KIND_GROUPS,
  VECTOR_KINDS,
  VECTOR_STAGES,
  kindStageCounts,
  recordedKindLayouts,
  type KindLayoutRecord,
} from "../packages/core/src/vector/kernels.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

/**
 * The vector path's kernel interface (docs/design/vector-drawing.md,
 * section 3.3; CS-261, V1): four stages per kind (cull, style, expand,
 * cover), every kind on the same four bind groups (the view, the world's
 * tables and arena, the kind's lists, the style). What broke before was
 * storage buffers per stage: the point cull once bound 13 in compute
 * against Apple's 10 (docs/design/gpu-limits-and-capacities.md). So the
 * budget is counted in storage buffers per stage, against the `base`
 * profile, from the layouts the engine really creates, and a kind that
 * joins the interface is counted by this test the day it joins.
 */

const STAGE_OF = {
  cull: "compute",
  expand: "vertex",
  cover: "fragment",
} as const satisfies Record<string, StageName>;

const MAX_STORAGE = BASE_BINDING_LIMITS.maxStorageBuffersPerShaderStage;

describe("the vector kernel interface's shape", () => {
  it("names four kinds and four stages", () => {
    expect([...VECTOR_KINDS]).toEqual(["point", "stroke", "fill", "glyph"]);
    expect([...VECTOR_STAGES]).toEqual(["cull", "style", "expand", "cover"]);
  });

  it("puts the same four groups in the same order for every kind", () => {
    expect(KIND_GROUPS).toEqual({ view: 0, world: 1, lists: 2, style: 3 });
    expect(Object.keys(KIND_GROUPS).length).toBeLessThanOrEqual(
      BASE_BINDING_LIMITS.maxBindGroups,
    );
  });
});

describe("storage buffers per stage, against the base profile", () => {
  let records: readonly KindLayoutRecord[] = [];

  beforeAll(async () => {
    installGpuGlobals();
    const device = fakeDevice({});
    installFakeNavigator(device);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const { POINT_STYLE_DEFAULTS } =
      await import("../packages/core/src/scene/RenderContext.ts");
    // Large limits so setup runs through; the budget is counted below.
    const engine = await Engine.create({ limits: "adapter" });
    const world = engine.createWorld();
    // Created on demand: a vector style's point cull.
    world.createPointCuller({ code: POINT_STYLE_DEFAULTS, uniforms: {} });
    // And a stroke set: its cull, expand and cover (CS-261, V2).
    const { StrokeSet } =
      await import("../packages/core/src/vector/StrokeSet.ts");
    const strokes = new StrokeSet(engine, world, {
      capacity: 8,
      origin: new Float64Array(3),
    });
    expect(strokes.capacity).toBe(8);
    records = recordedKindLayouts(engine["ctx"].device);
  });

  it("records each stage of the points' kind", () => {
    const points = records.filter((r) => r.kind === "point");
    expect(new Set(points.map((r) => r.stage))).toEqual(
      new Set(["cull", "expand", "cover"]),
    );
  });

  it("records each stage of the strokes' kind", () => {
    const strokes = records.filter((r) => r.kind === "stroke");
    expect(new Set(strokes.map((r) => r.stage))).toEqual(
      new Set(["cull", "expand", "cover"]),
    );
  });

  it("counts something in every recorded stage, so the budget isn't met vacuously", () => {
    // A cull, an expand and a cover stage each bind storage buffers in
    // their own shader stage: zero would mean the count read the wrong stage
    // or no entries.
    for (const r of records) {
      expect(
        kindStageCounts(r)[STAGE_OF[r.stage]].storageBuffers,
        `${r.label} (${r.stage})`,
      ).toBeGreaterThan(0);
    }
  });

  it("fits every recorded stage in the base tier", () => {
    const over = records
      .map((r) => ({
        r,
        count: kindStageCounts(r)[STAGE_OF[r.stage]].storageBuffers,
      }))
      .filter(({ count }) => count > MAX_STORAGE)
      .map(({ r, count }) => `${r.label}: ${count}/${MAX_STORAGE}`);
    expect(over).toEqual([]);
  });

  it("uses at most the shared four groups, in their places", () => {
    for (const r of records) {
      expect(r.groups.length, r.label).toBeLessThanOrEqual(4);
      // A kind's pipeline layouts hold the view's group first.
      expect(r.groups[KIND_GROUPS.view], r.label).toBeDefined();
    }
  });

  it("keeps the point cull's compute stage within the base tier's limit", () => {
    // Eight today, the base tier's limit and no headroom: the cull's own
    // group 2 (a uniform, the arena, counts and three splat buffers) and
    // the world's three tables. A stage that needs another moves a list
    // into the world's tables, as the design says (section 14).
    const cull = records.find(
      (r) => r.kind === "point" && r.stage === "cull" && r.style,
    )!;
    const count = kindStageCounts(cull).compute.storageBuffers;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(MAX_STORAGE);
  });
});
