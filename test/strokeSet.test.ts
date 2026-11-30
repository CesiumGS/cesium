import { beforeAll, describe, expect, it, vi } from "vitest";
import { recordedKindLayouts } from "../packages/core/src/vector/kernels.ts";
import { fakeEngine } from "./fakeGpu.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { StrokeSet } from "../packages/core/src/vector/StrokeSet.ts";
import {
  StrokeCuller,
  packStrokeStyle,
  resolveStrokeStyle,
  STROKE_STYLE_BYTES,
} from "../packages/core/src/vector/StrokeCuller.ts";
import {
  drawStroke,
  drawStrokes,
  strokeDraws,
} from "../packages/core/src/render/world/strokeDraws.ts";
import {
  recordedIn,
  strokeBatch,
} from "../packages/core/src/render/world/surfaceKeys.ts";

/**
 * The stroke kind through the engine's seams (CS-261, V2), on the fake
 * device, which records commands and draws nothing: its geometry is the CPU
 * twin's (test/strokeGeometry.test.ts), and its pixels the Lab's.
 */

const ORIGIN = new Float64Array([6378137, 0, 0]);

/** A recorder standing in for a pass encoder: what it was asked, in order. */
function recorder() {
  const calls: Array<[string, ...unknown[]]> = [];
  const pass = new Proxy(
    {},
    {
      get:
        (_t, name: string) =>
        (...args: unknown[]) => {
          calls.push([name, ...args]);
        },
    },
  );
  return { pass: pass as never, calls };
}

describe("a stroke set", () => {
  let engine: Engine;
  let world: World;

  beforeAll(async () => {
    engine = await fakeEngine();
    world = engine.createWorld();
  });

  const lines = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      positions: [
        ORIGIN[0]! + i * 10,
        0,
        0,
        ORIGIN[0]! + i * 10 + 5,
        5,
        0,
        ORIGIN[0]! + i * 10 + 10,
        0,
        0,
      ],
    }));

  it("is a point mesh of strokes' vertices that no bundle records", async () => {
    const set = new StrokeSet(engine, world, {
      capacity: 64,
      origin: ORIGIN,
      style: { width: 4, join: "round", cap: "round" },
    });
    expect(set.mesh.points.kind).toBe("stroke");
    // A segment's body and its two caps: three words of list a vertex.
    expect(set.mesh.points.listFactor).toBe(3);
    const draw = world["raster"].pointDraws.get(set.draw.index)!;
    expect(strokeBatch(draw.batch)).toBe(true);
    draw.batch.shown = 1;
    for (const kind of [
      "opaque",
      "shadow",
      "depth",
      "pick",
      "prepass",
    ] as const) {
      expect(recordedIn(world as never, kind, draw.batch, true), kind).toBe(
        false,
      );
    }
    set.destroy();
  });

  it("gives back its whole list when it goes: three words a vertex", () => {
    const set = new StrokeSet(engine, world, { capacity: 16, origin: ORIGIN });
    const draw = world["raster"].pointDraws.get(set.draw.index)!;
    const released = vi.spyOn(world.slabs.get(set.mesh.slab).vertex, "release");
    set.destroy();
    expect(released).toHaveBeenCalledWith(draw.list, 16 * 4 * 3);
    released.mockRestore();
  });

  it("stores each line as float32 meters from its origin, with its flags", () => {
    const set = new StrokeSet(engine, world, { capacity: 16, origin: ORIGIN });
    const written = set.setLines([
      { positions: [ORIGIN[0]! + 1, 2, 3, ORIGIN[0]! + 4, 6, 3], row: 7 },
      {
        positions: [ORIGIN[0]!, 0, 0, ORIGIN[0]! + 1, 0, 0],
        cutStart: true,
        cutEnd: true,
      },
    ]);
    expect(written).toEqual({
      vertices: 4,
      droppedLines: 0,
      droppedVertices: 0,
    });
    expect(set.vertices).toBe(4);
    set.destroy();
  });

  it("counts the lines it leaves out for want of room, on Engine.errors", () => {
    const set = new StrokeSet(engine, world, {
      capacity: 4,
      origin: ORIGIN,
      name: "roads",
    });
    // Two lines of three vertices: the second doesn't fit.
    const written = set.setLines(lines(2));
    expect(written).toEqual({
      vertices: 3,
      droppedLines: 1,
      droppedVertices: 3,
    });
    const error = engine.errors.find((e) => e.message.includes('"roads"'));
    expect(error?.kind).toBe("resource");
    expect(error?.message).toContain("1 lines (3 vertices) left out");
    expect(error?.message).toContain("capacity is 4 vertices");
    set.destroy();
  });

  it("culls through the kernel interface, once its pipelines are made", async () => {
    const set = new StrokeSet(engine, world, { capacity: 16, origin: ORIGIN });
    const draw = world["raster"].pointDraws.get(set.draw.index)!;
    const culler = draw.culler as StrokeCuller;
    expect(culler.kind).toBe("stroke");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(culler.ready).toBe(true);
    const { pass, calls } = recorder();
    culler.encode(pass, 2, 1);
    const names = calls.map((c) => c[0]);
    expect(names).toEqual([
      "setBindGroup",
      "setPipeline",
      "dispatchWorkgroups",
      "setPipeline",
      "dispatchWorkgroups",
    ]);
    // The style is group 3; the cull then its arguments, one workgroup.
    expect(calls[0]![1]).toBe(3);
    expect(calls[2]!.slice(1)).toEqual([2, 1]);
    expect(calls[4]!.slice(1)).toEqual([1]);
    set.destroy();
  });

  it("says nothing drew in direct submission, which issues no point draw", async () => {
    const set = new StrokeSet(engine, world, { capacity: 16, origin: ORIGIN });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const raster = world["raster"];
    raster.pointDraws.get(set.draw.index)!.batch.shown = 1;
    const was = raster._submission;
    raster._submission = "direct";
    try {
      const { pass, calls } = recorder();
      expect(drawStrokes(world as never, pass)).toBe(false);
      expect(calls).toEqual([]);
    } finally {
      raster._submission = was;
    }
    set.destroy();
  });

  it("draws opaque sets in the opaque pass and translucent ones into the layer", async () => {
    const opaque = new StrokeSet(engine, world, {
      capacity: 16,
      origin: ORIGIN,
      style: { opacity: 1 },
    });
    const glass = new StrokeSet(engine, world, {
      capacity: 16,
      origin: ORIGIN,
      style: { opacity: 0.5 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const set of [opaque, glass]) {
      world["raster"].pointDraws.get(set.draw.index)!.batch.shown = 1;
    }
    const raster = world["raster"];
    expect(
      strokeDraws({ raster }, false).map((d) => d.culler.translucent),
    ).toEqual([false]);
    expect(
      strokeDraws({ raster }, true).map((d) => d.culler.translucent),
    ).toEqual([true]);
    const one = recorder();
    expect(drawStrokes(world as never, one.pass)).toBe(true);
    const names = one.calls.map((c) => c[0]);
    // Its pipeline and four groups, then the indirect draw.
    expect(names.filter((n) => n === "setBindGroup")).toHaveLength(4);
    expect(names).toContain("setPipeline");
    expect(names.at(-1)).toBe("drawIndirect");
    const layer = recorder();
    const depth = {} as GPUTextureView;
    const [entry] = strokeDraws({ raster }, true);
    expect(drawStroke(world as never, layer.pass, entry!, depth)).toBe(true);
    expect(layer.calls.map((c) => c[0]).at(-1)).toBe("drawIndirect");
    // The layer draw's pipeline is not the opaque one's.
    expect(layer.calls.find((c) => c[0] === "setPipeline")![1]).not.toBe(
      one.calls.find((c) => c[0] === "setPipeline")![1],
    );
    opaque.destroy();
    glass.destroy();
  });
});

describe("a stroke style", () => {
  it("is packed as strokes.slang's block: linear color, opacity, width, join, cap, unit", () => {
    const style = resolveStrokeStyle({
      color: [1, 1, 1],
      opacity: 0.5,
      width: 3,
      widthUnit: "meters",
      join: "round",
      cap: "square",
      miterLimit: 2,
    });
    const data = packStrokeStyle(style);
    expect(data.byteLength).toBe(STROKE_STYLE_BYTES);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    expect([...f.slice(0, 6)]).toEqual([1, 1, 1, 0.5, 3, 2]);
    expect([...u.slice(6, 9)]).toEqual([2, 1, 1]);
  });

  it("takes sRGB to linear light", () => {
    const style = resolveStrokeStyle({ color: [0.5, 0, 1] });
    expect(style.rgb[0]).toBeCloseTo(0.214, 3);
    expect(style.rgb[2]).toBe(1);
    expect(resolveStrokeStyle({ color: "#ffffff" }).rgb[0]).toBeCloseTo(1, 6);
  });

  it("refuses a width that is not a length", () => {
    expect(() => resolveStrokeStyle({ width: -1 })).toThrow(/width/);
    expect(() => resolveStrokeStyle({ width: NaN })).toThrow(/width/);
    expect(() => resolveStrokeStyle({ color: "no such color" })).toThrow(
      /CSS color/,
    );
  });
});

describe("the stroke kind's layouts", () => {
  it("are recorded on the shared groups, within the base tier", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld();
    const set = new StrokeSet(engine, world, { capacity: 8, origin: ORIGIN });
    const records = recordedKindLayouts(engine["ctx"].device).filter(
      (r) => r.kind === "stroke",
    );
    expect(new Set(records.map((r) => r.stage))).toEqual(
      new Set(["cull", "expand", "cover"]),
    );
    for (const r of records) {
      expect(r.groups.length, r.label).toBe(4);
    }
    set.destroy();
  });
});
