import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  renderFeatureContext,
  SEAM_TABLES,
  shaderSeamBypasses,
} from "../packages/core/src/render/features/context.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import { Engine } from "../packages/core/src/scene/Engine.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { View } from "../packages/core/src/scene/View.ts";
import { World } from "../packages/core/src/scene/World.ts";
import { fakeEngine } from "./fakeGpu.ts";
import {
  CONTEXT_MODULE,
  contextType,
  featureBypasses,
  featureProgram,
  reachable,
} from "./renderFeatureSeam.ts";
import { sampleFeature } from "./renderFeatures/sampleFeature.ts";

/**
 * A render feature's context reaches the GPU only through the seams
 * (CS-968's answer A, CS-972; packages/core/src/render/features/context.ts).
 * A feature can be a module from outside the engine, so this is a boundary:
 * no WebGPU object, and no object that holds one, is reachable from the
 * context, by its types or at run time. test/seams.test.ts runs the seams'
 * bypass detectors over every render feature module outside the engine.
 */

const repo = fileURLToPath(new URL("..", import.meta.url));

const square: MeshData = {
  positions: new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
};

/** A key no real object has: the fake device's objects answer every key (test/fakeGpu.ts). */
const PROBE = "notAMemberOfAnyRealObject";

/**
 * Every way a fake WebGPU object, the engine, a world or a view is
 * reachable from `root` at run time, through own properties (symbols and
 * non-enumerable ones too) and prototypes, and every getter on the way (a
 * getter can hand anything out, so the context has none). Functions are
 * walked as objects: what they close over is out of reach.
 */
function runtimeReach(root: unknown, name: string): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const builtins = new Set<unknown>([
    Object.prototype,
    Function.prototype,
    Array.prototype,
    Map.prototype,
    Set.prototype,
    Promise.prototype,
  ]);
  const walk = (value: unknown, path: string): void => {
    if (
      (typeof value !== "object" && typeof value !== "function") ||
      value === null ||
      seen.has(value) ||
      builtins.has(value)
    ) {
      return;
    }
    seen.add(value);
    if (typeof (value as Record<string, unknown>)[PROBE] !== "undefined") {
      out.push(`${path}: a WebGPU object`);
      return;
    }
    for (const [type, label] of [
      [Engine, "the engine"],
      [World, "a world"],
      [View, "a view"],
    ] as const) {
      if (value instanceof type) {
        out.push(`${path}: ${label}`);
        return;
      }
    }
    if (ArrayBuffer.isView(value)) {
      return;
    }
    for (const key of Reflect.ownKeys(value)) {
      const d = Object.getOwnPropertyDescriptor(value, key)!;
      const at = `${path}.${String(key)}`;
      if (d.get || d.set) {
        out.push(`${at}: a getter or setter`);
        continue;
      }
      walk(d.value, at);
    }
    walk(Object.getPrototypeOf(value), `${path}.__proto__`);
  };
  walk(root, name);
  return out;
}

describe("the render feature context's detectors flag bypasses", () => {
  it("a WebGPU object, or a holder of one, reachable from a context's types", () => {
    const path = join(repo, "test", "plantedContext.ts");
    const program = featureProgram([], {
      [path]: `import type { World } from "../packages/core/src/scene/World.ts";
import type { WorldRaster } from "../packages/core/src/render/world/worldRaster.ts";
export interface Planted {
  readonly count: number;
  readonly device: GPUDevice;
  world(): World;
  encode(f: (pass: GPUComputePassEncoder) => void): void;
  readonly buffers: Map<string, GPUBuffer>;
  readonly raster: Promise<WorldRaster>;
  readonly anything: unknown;
  readonly loose: object;
  readonly handle: { readonly inner: { readonly queue: GPUQueue } };
  readonly gpu: Navigator["gpu"];
}`,
    });
    const found = reachable(
      program,
      contextType(program, path, "Planted"),
      "planted",
    );
    const what = (f: string) => f.slice(f.indexOf(": ") + 2).split(" ")[0];
    expect(found.map(what).sort()).toEqual(
      [
        "GPUDevice",
        "World",
        "GPUComputePassEncoder",
        "GPUBuffer",
        "WorldRaster",
        "unknown",
        "object",
        "GPUQueue",
        "GPU",
      ].sort(),
    );
    expect(found).toContain(
      "planted.handle.inner.queue: GPUQueue (a WebGPU object, or the way to one)",
    );
    expect(found).toContain(
      "planted.encode(f)(pass): GPUComputePassEncoder (a WebGPU object, or the way to one)",
    );
  });

  it("a feature module that reaches the GPU around its context", () => {
    const path = join(repo, "test", "renderFeatures", "planted.ts");
    const program = featureProgram([], {
      [path]: `import type { RenderFeatureContext } from "../../packages/core/src/render/features/context.ts";
import type { Engine } from "../../packages/core/src/scene/Engine.ts";
import { RECORD_WORDS } from "../../packages/core/src/render/layout.ts";
export function planted(ctx: RenderFeatureContext, engine: Engine): void {
  const device = engine.gpu.device;
  const world = (ctx as any).world;
  void world.raster;
  let buffer: GPUBuffer | undefined;
  void navigator.gpu;
  void RECORD_WORDS;
  void device;
  void buffer;
}`,
    });
    const file = program.getSourceFile(path)!;
    const lines = featureBypasses(program, file).map((f) =>
      Number(f.split(":")[0]),
    );
    // The engine's import and parameter, the layout's import, the device,
    // the cast and what it reads, the buffer's type, the GPU.
    expect([...new Set(lines)]).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 11, 12]);
  });

  it("a custom shader whose own code names a seam's table or binds outside its uniforms", () => {
    const shader = new CustomShader({
      label: "planted",
      fragment: `@group(1) @binding(0) var<storage, read> mine: array<u32>;
fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  // records[0] in a comment is fine.
  let flags = records[0].flags;
}`,
    });
    expect(shaderSeamBypasses(shader)).toEqual([
      "fragment stage:4 names records",
      "fragment stage:1 binds mine at group 1, binding 0",
    ]);
    // Uniforms and textures in their range of group 2 are its own.
    const own = new CustomShader({
      label: "own",
      uniforms: { gain: { type: "f32", value: 1 } },
      fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  (*material).baseColor = (*material).baseColor * uniforms.gain;
}`,
    });
    expect(shaderSeamBypasses(own)).toEqual([]);
  });
});

describe("a render feature's context", () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = await fakeEngine();
  });

  it("reaches no WebGPU object, nor anything that holds one, by its types", () => {
    const program = featureProgram([CONTEXT_MODULE]);
    expect(reachable(program, contextType(program), "context")).toEqual([]);
    // The walk reaches the engine's types it hands out: it isn't empty by mistake.
    const grant = contextType(program, CONTEXT_MODULE, "RenderFeatureGrant");
    expect(
      program
        .getTypeChecker()
        .getPropertiesOfType(grant)
        .map((p) => p.getName()),
    ).toEqual(["context", "revoke"]);
  }, 120_000);

  it("reaches no WebGPU object, the engine, a world or a view at run time", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "probe",
      world,
      engine.queries,
    );
    const mesh = context.draws.addMesh(square);
    const material = context.materials.add({ baseColor: [1, 0, 0, 1] });
    const draw = context.draws.addDraw({ mesh, material });
    const standing = context.rays.standing(
      () => ({ anchor: undefined, seconds: 0, rays: [], targets: [] }),
      () => {},
    );
    expect(runtimeReach(context, "context")).toEqual([]);
    expect(runtimeReach({ mesh, material, draw, standing }, "made")).toEqual(
      [],
    );
    standing.dispose();
    // Frozen all the way down: a feature can't swap a function for its own.
    expect(Object.isFrozen(context)).toBe(true);
    expect(Object.isFrozen(context.draws)).toBe(true);
    expect(Object.isFrozen(context.materials)).toBe(true);
    expect(Object.isFrozen(context.rays)).toBe(true);
    // The walk sees what the world holds.
    expect(runtimeReach({ world }, "probe")).toEqual(["probe.world: a world"]);
    expect(runtimeReach({ d: engine.gpu.device }, "probe")).toEqual([
      "probe.d: a WebGPU object",
    ]);
    revoke();
    world.destroy();
  });

  it("touches only what it made", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "own",
      world,
      engine.queries,
    );
    const theirs = world.addMesh(square);
    const theirMaterial = world.addMaterial({ baseColor: [0, 1, 0, 1] });
    const theirDraw = world.addDraw({ mesh: theirs });
    expect(() => context.draws.addDraw({ mesh: theirs })).toThrow(
      /mesh must be one it added/,
    );
    const mesh = context.draws.addMesh(square);
    expect(() =>
      context.draws.addDraw({ mesh, material: theirMaterial }),
    ).toThrow(/isn't one it added/);
    // A handle it was given, or one forged with the same slot and generation.
    const forged = { ...theirDraw };
    for (const draw of [theirDraw, forged]) {
      expect(() => context.draws.setColor(draw, [1, 0, 0, 1])).toThrow(
        /isn't one it added/,
      );
      expect(() => context.draws.removeDraw(draw)).toThrow(
        /isn't one it added/,
      );
      expect(context.draws.hasDraw(draw)).toBe(false);
    }
    expect(() => context.draws.removeMesh(theirs)).toThrow(
      /isn't one it added/,
    );
    expect(() => context.materials.remove(theirMaterial)).toThrow(
      /isn't one it added/,
    );
    expect(world.hasDraw(theirDraw)).toBe(true);
    // The default material and its own are fine.
    const draw = context.draws.addDraw({ mesh, material: 0 });
    const material = context.materials.add({ baseColor: [0, 0, 1, 1] });
    context.draws.setMaterial(draw, material);
    expect(context.draws.hasDraw(draw)).toBe(true);
    // What it was handed can't be changed to name another draw or mesh:
    // it holds frozen copies, and only the context knows the world's own.
    expect(() => {
      (draw as { index: number }).index = theirDraw.index;
    }).toThrow(TypeError);
    expect(() => {
      (mesh as { firstIndex: number }).firstIndex = 0;
    }).toThrow(TypeError);
    expect(Object.isFrozen(mesh.streams)).toBe(true);
    // Its rays meet no tileset: that is the engine's object.
    expect(() =>
      context.rays.castRays({
        anchor: undefined,
        seconds: 0,
        rays: [],
        targets: [{ kind: "tileset", tileset: {} } as never],
      }),
    ).toThrow(/a ray's target is the terrain, the draws or a body/);
    const lookalike = { ...draw };
    expect(context.draws.hasDraw(lookalike)).toBe(false);
    expect(() => context.draws.setVisible(lookalike, false)).toThrow(
      /isn't one it added/,
    );
    revoke();
    world.destroy();
  });

  it("refuses a shader that goes around the seams", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "shader",
      world,
      engine.queries,
    );
    const mesh = context.draws.addMesh(square);
    const bypass = new CustomShader({
      label: "reads placements",
      vertex: `fn vertexMain(vsInput: VertexInput, vsOutput: ptr<function, VertexOutput>) {
  let p = placements[0];
}`,
    });
    expect(() => context.draws.addDraw({ mesh, shader: bypass })).toThrow(
      /reads placements goes around the seams \(vertex stage:2 names placements\)/,
    );
    const draw = context.draws.addDraw({ mesh });
    expect(() => context.draws.setShader(draw, bypass)).toThrow(
      /goes around the seams/,
    );
    context.draws.setShader(draw, new CustomShader({ label: "plain" }));
    revoke();
    world.destroy();
  });

  it("names every table the surface's and placements' Slang binds in groups 1 and 2", () => {
    const shaders = join(repo, "packages", "core", "src", "shaders");
    const bound = (file: string, group: number) =>
      [
        ...readFileSync(join(shaders, file), "utf8").matchAll(
          new RegExp(
            String.raw`\[\[vk::binding\((\d+), ${group}\)\]\]\s*[\w<>, ]+?\s(\w+);`,
            "g",
          ),
        ),
      ].map((m) => ({ binding: Number(m[1]), name: m[2]! }));
    const tables = [
      ...bound("surface.slang", 1),
      ...bound("placement.slang", 1),
      // Group 2's material and property textures; its uniforms are a shader's own.
      ...bound("surface.slang", 2).filter(
        (b) => b.binding < 10 || b.binding >= 20,
      ),
    ].map((b) => b.name);
    expect([...new Set(tables)].sort()).toEqual([...SEAM_TABLES].sort());
  });

  it("ends with revoke: what it added is removed, and every call throws", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "ends",
      world,
      engine.queries,
    );
    const feature = sampleFeature(context);
    expect(feature.draws).toBe(1);
    const before = world.materialsInUse;
    const mesh = context.draws.addMesh(square);
    const draw = context.draws.addDraw({ mesh });
    context.materials.add({ baseColor: [0.5, 0.5, 0.5, 1] });
    expect(world.materialsInUse).toBe(before + 1);
    revoke();
    revoke();
    expect(world.hasDraw(draw)).toBe(false);
    expect(world.materialsInUse).toBe(before - 1);
    expect(() => context.draws.addMesh(square)).toThrow(/revoked/);
    expect(() => feature.tint([1, 1, 1, 1])).toThrow(/revoked/);
    expect(() =>
      context.rays.castRays({
        anchor: undefined,
        seconds: 0,
        rays: [],
        targets: [],
      }),
    ).toThrow(/revoked/);
    world.destroy();
  });
});
