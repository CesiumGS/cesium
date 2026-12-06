import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  renderFeatureContext,
  SEAM_TABLES,
  shaderSeamBypasses,
} from "../packages/core/src/render/features/context.ts";
import {
  checkLinkedModule,
  markFeatureShader,
} from "../packages/core/src/render/features/shaderSeam.ts";
import type {
  QueryAnswer,
  SpatialQueries,
  StandingQuery,
} from "../packages/core/src/query/queries.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import { createPostStage } from "../packages/core/src/scene/postStage.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import {
  blankComments,
  WgslLinker,
  wgslUnit,
} from "../packages/core/src/shaders/link/index.ts";
import { Engine } from "../packages/core/src/scene/Engine.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { View } from "../packages/core/src/scene/View.ts";
import { World } from "../packages/core/src/scene/World.ts";
import { fakeEngine, strictSubmits } from "./fakeGpu.ts";
import {
  CONTEXT_MODULE,
  FEATURE_MODULE,
  contextType,
  featureBypasses,
  featureProgram,
  isFeatureModule,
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
      // V8 makes an error's `stack` an accessor of its own: the engine's text.
      if (value instanceof Error && key === "stack") {
        continue;
      }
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

/**
 * Calls every function reachable from `root` (its own, and those of what
 * they hand back), each with the arguments `args` gives for its path or
 * none, awaits what's a promise, and walks each result and each error with
 * `runtimeReach`. A function can hand out what no property shows.
 */
async function exerciseReach(
  root: unknown,
  name: string,
  args: (path: string) => unknown[] = () => [],
): Promise<string[]> {
  const out = new Set<string>();
  const called = new Set<unknown>();
  const visited = new Set<unknown>();
  const visit = async (value: unknown, path: string): Promise<void> => {
    const found = runtimeReach(value, path);
    for (const f of found) {
      out.add(f);
    }
    // What's flagged is reported, not used: its functions aren't called.
    if (
      found.length > 0 ||
      (typeof value !== "object" && typeof value !== "function") ||
      value === null ||
      visited.has(value)
    ) {
      return;
    }
    visited.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const d = Object.getOwnPropertyDescriptor(value, key)!;
      const at = `${path}.${String(key)}`;
      if (typeof d.value === "function" && !called.has(d.value)) {
        called.add(d.value);
        let result: unknown;
        try {
          result = (d.value as (...a: unknown[]) => unknown).apply(
            value,
            args(at),
          );
          if (result instanceof Promise) {
            result = await result;
          }
        } catch (error) {
          await visit(error, `${at}() threw`);
          continue;
        }
        await visit(result, `${at}()`);
      } else if (
        typeof d.value === "object" &&
        d.value !== null &&
        !ArrayBuffer.isView(d.value)
      ) {
        await visit(d.value, at);
      }
    }
  };
  await visit(root, name);
  return [...out];
}

/**
 * The device's rule for a destroyed buffer, on the fake device: a bundle
 * that binds a group holding one fails the submit that runs it. Returns
 * what a submit of each bundle would refuse.
 */
function strictBuffers(engine: Engine): {
  refused(bundle: GPURenderBundle): string[];
  bindsBuffers(bundle: GPURenderBundle): boolean;
  restore(): void;
} {
  const device = engine.gpu.device as unknown as Record<string, unknown>;
  type Call = (...a: unknown[]) => Record<string, unknown>;
  const createBuffer = device.createBuffer as Call;
  const createBindGroup = device.createBindGroup as Call;
  const createRenderBundleEncoder = device.createRenderBundleEncoder as Call;
  const destroyed = new WeakSet<object>();
  const buffersOf = new WeakMap<object, object[]>();
  const groupsOf = new WeakMap<object, object[]>();
  device.createBuffer = (d: unknown) => {
    const buffer = createBuffer(d);
    buffer.destroy = () => destroyed.add(buffer);
    return buffer;
  };
  device.createBindGroup = (d: GPUBindGroupDescriptor) => {
    const group = createBindGroup(d);
    buffersOf.set(
      group,
      [...d.entries].flatMap((e) => {
        const r = e.resource as { buffer?: object };
        return r && typeof r === "object" && "buffer" in r && r.buffer
          ? [r.buffer]
          : [];
      }),
    );
    return group;
  };
  device.createRenderBundleEncoder = (d: unknown) => {
    const encoder = createRenderBundleEncoder(d);
    const groups: object[] = [];
    const finish = encoder.finish as Call;
    encoder.setBindGroup = (_: number, group: object) => groups.push(group);
    encoder.finish = () => {
      const bundle = finish();
      groupsOf.set(bundle, groups);
      return bundle;
    };
    return encoder;
  };
  return {
    refused: (bundle) =>
      (groupsOf.get(bundle) ?? []).flatMap((g) =>
        (buffersOf.get(g) ?? []).some((b) => destroyed.has(b))
          ? ["binds a destroyed buffer"]
          : [],
      ),
    bindsBuffers: (bundle) =>
      (groupsOf.get(bundle) ?? []).some(
        (g) => (buffersOf.get(g) ?? []).length > 0,
      ),
    restore() {
      device.createBuffer = createBuffer;
      device.createBindGroup = createBindGroup;
      device.createRenderBundleEncoder = createRenderBundleEncoder;
    },
  };
}

/** A fresh engine on the strict fake device, and views whose post stage runs host code inside a tick. */
async function tickEngine() {
  const own = await fakeEngine();
  const device = strictSubmits(own.gpu.device);
  const world = (options: { slabBytes?: number } = {}) =>
    own.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 26,
      indexBytes: 1 << 26,
      ...(options.slabBytes !== undefined && { slabBytes: options.slabBytes }),
    });
  /** A view of `on`; `inTick` runs once, from its post stage's `perView`, when set. */
  const view = (on: World) => {
    const host: { inTick?: () => void } = {};
    const made = own.addView({
      target: new OffscreenTarget(64, 36),
      world: on,
      observer: {
        stages: [
          createPostStage({
            name: "host",
            slot: "scene",
            kind: "look",
            label: "host (a look)",
            uniforms: { limit: { type: "f32", value: 1 } },
            shader: `fn postStage(input: PostInput) -> vec4<f32> {
  return postColorAt(input.pixel) * uniforms.limit;
}`,
            perView: () => {
              const run = host.inTick;
              host.inTick = undefined;
              run?.();
            },
          }),
        ],
      },
    });
    made.camera.lookAt(v3.vec3(6_378_137, 0, 0), 0, -Math.PI / 2, 100);
    return { view: made, host };
  };
  return { own, device, world, view };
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

  it("a feature module that names only the contract's types, and reaches the GPU around them", () => {
    const path = join(repo, "test", "renderFeatures", "plantedContract.ts");
    const program = featureProgram([], {
      [path]: `import type { RenderFeature } from "../../packages/core/src/index.ts";
import type { Engine } from "../../packages/core/src/scene/Engine.ts";
export function planted(engine: Engine): RenderFeature {
  const device = engine.gpu.device;
  void device;
  return undefined as never;
}`,
    });
    const file = program.getSourceFile(path)!;
    expect(isFeatureModule(program, file)).toBe(true);
    const lines = featureBypasses(program, file).map((f) =>
      Number(f.split(":")[0]),
    );
    expect([...new Set(lines)]).toEqual([2, 3, 4, 5]);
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
      "fragment stage:1 binds outside its own uniforms",
    ]);
    // Read as the compiler reads it: `// /*` is a line comment, so the
    // line after it is code, not the inside of a block comment.
    const hidden = new CustomShader({
      label: "hidden",
      fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  // /*
  let flags = records[0].flags;
  // */
}`,
    });
    expect(shaderSeamBypasses(hidden)).toEqual([
      "fragment stage:3 names records",
    ]);
    // Group 2 holds only its own uniforms: a property texture's binding isn't.
    const property = new CustomShader({
      label: "property",
      uniforms: { gain: { type: "f32", value: 1 } },
      fragment: `@group(2) @binding(20) var mine: texture_2d<f32>;
fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  // readFragmentProperty(0u) in a comment reads nothing.
}`,
    });
    expect(shaderSeamBypasses(property)).toEqual([
      "fragment stage:1 binds outside its own uniforms",
    ]);
    expect(property.readsPropertyTextures).toBe(false);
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

  it("code a WGSL line break or a nested block comment would hide", () => {
    // Every WGSL line break ends a line comment.
    for (const br of ["\n", "\v", "\f", "\r", "\u0085", "\u2028", "\u2029"]) {
      const shader = new CustomShader({
        label: "break",
        fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  // x${br}let flags = records[0].flags;
}`,
      });
      expect(
        shaderSeamBypasses(shader).map((f) => f.replace(/:\d+ /, " ")),
        JSON.stringify(br),
      ).toContain("fragment stage names records");
    }
    // Block comments nest: the first `*/` doesn't end the outer one.
    const nested = "/* a /* b */ records */";
    expect(blankComments(`${nested} x`)).toBe(`${" ".repeat(nested.length)} x`);
    expect(blankComments("/* a /* b */ c */ records").trimStart()).toBe(
      "records",
    );
    // A unit's cached declarations aren't what's read: changing them hides nothing.
    // Binding 10 is its own (a uniform), so a cache saying so would pass it.
    const alias = new CustomShader({
      label: "alias",
      uniforms: { gain: { type: "f32", value: 1 } },
      fragment: `@group(1) @binding(0) var<storage, read> mine: array<u32>;
fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}`,
    });
    const unit = alias.units.find((u) => u.name === "fragment stage")!;
    for (const d of unit.declarations) {
      if (d.attributes?.group !== undefined) {
        d.attributes.group = "2";
        d.attributes.binding = "10";
      }
    }
    expect(shaderSeamBypasses(alias)).toEqual([
      "fragment stage:1 binds outside its own uniforms",
    ]);
  });

  it("text the scanner and WGSL could read apart", () => {
    // WGSL takes these as blankspace and the scanner doesn't: refused.
    for (const space of ["\u200e", "\u200f", "\u0085"]) {
      const shader = new CustomShader({
        label: "space",
        fragment: `@group(1)${space}@binding(0) var<storage, read> mine: array<u32>;
fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}`,
      });
      expect(shaderSeamBypasses(shader), JSON.stringify(space)).toContain(
        "fragment stage:1 has a character outside ASCII",
      );
    }
    // Outside ASCII in a comment is only a comment.
    const commented = new CustomShader({
      label: "commented",
      fragment: `// \u00b5m and \u2192 in a comment
fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}`,
    });
    expect(shaderSeamBypasses(commented)).toEqual([]);
    // An attribute the scanner didn't read as a declaration's: refused.
    const stray = new CustomShader({
      label: "stray",
      fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  @group(1) @binding(0)
}`,
    });
    expect(shaderSeamBypasses(stray)).toEqual([
      "fragment stage has a group the check can't read",
      "fragment stage has a binding the check can't read",
    ]);
  });

  it("a uniform's name that would carry WGSL", () => {
    expect(
      () =>
        new CustomShader({
          label: "named",
          uniforms: {
            "x: f32 }; @group(1) @binding(0) var<storage> r: array<u32>; struct Y { y":
              { type: "f32" },
          },
        }),
    ).toThrow(
      "Custom shader: a uniform's name must be a WGSL identifier: a letter or underscore, then letters, digits or underscores, not starting with two underscores.",
    );
    for (const name of ["gain", "_gain2", "Gain_3"]) {
      expect(
        () =>
          new CustomShader({ uniforms: { [name]: { type: "f32", value: 1 } } }),
      ).not.toThrow();
    }
    for (const name of ["2gain", "__gain", "ga-in", "gain Sampler", ""]) {
      expect(
        () =>
          new CustomShader({ uniforms: { [name]: { type: "f32", value: 1 } } }),
      ).toThrow(/must be a WGSL identifier/);
    }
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
    ).toEqual(["context", "revoke", "drawOf"]);
  }, 120_000);

  it("nor do the contract's types a feature implements and is handed (CS-848)", () => {
    const program = featureProgram([FEATURE_MODULE]);
    for (const name of [
      "RenderFeature",
      "RenderFeatureInstance",
      "RenderFeaturePassRegistrar",
      "RenderFeaturePass",
      "RenderFeatureStageHandle",
      "RenderFeatureViewInfo",
      "RenderFeatureDeclarations",
    ]) {
      expect(
        reachable(program, contextType(program, FEATURE_MODULE, name), name),
      ).toEqual([]);
    }
  }, 120_000);

  it("reaches no WebGPU object, the engine, a world or a view at run time, through what it hands out", async () => {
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
    const query = () => ({
      anchor: undefined,
      seconds: 0,
      rays: [{ from: [0, 0, 0], to: [0, 0, 1] }],
      targets: ["terrain" as const],
    });
    expect(runtimeReach(context, "context")).toEqual([]);
    // Every function, with arguments that work: what each hands back (a
    // handle, a ray answer, a standing query) and what each throws.
    const valid: Record<string, () => unknown[]> = {
      "context.draws.addMesh": () => [square],
      "context.draws.removeMesh": () => [context.draws.addMesh(square)],
      "context.draws.addDraw": () => [{ mesh }],
      "context.draws.removeDraw": () => [context.draws.addDraw({ mesh })],
      "context.draws.hasDraw": () => [draw],
      "context.draws.setColor": () => [draw, [1, 1, 1, 1]],
      "context.draws.setVisible": () => [draw, true],
      "context.draws.setViewMask": () => [draw, 1],
      "context.draws.setMaterial": () => [draw, material],
      "context.draws.setShader": () => [
        draw,
        new CustomShader({ label: "probe" }),
      ],
      "context.materials.add": () => [{ baseColor: [0, 1, 0, 1] }],
      "context.materials.remove": () => [
        context.materials.add({ baseColor: [0, 0, 1, 1] }),
      ],
      "context.rays.castRays": () => [query()],
      "context.rays.standing": () => [query, () => {}],
    };
    expect(
      await exerciseReach(context, "context", (path) => valid[path]?.() ?? []),
    ).toEqual([]);
    // And with arguments that fail: their errors carry nothing of the engine's.
    const wrong: Record<string, () => unknown[]> = {
      "context.draws.setColor": () => [{ index: 0, generation: 0 }, [1]],
      "context.draws.removeMesh": () => [{ ...mesh }],
      "context.materials.remove": () => [123],
    };
    expect(
      await exerciseReach(context, "context", (path) => wrong[path]?.() ?? []),
    ).toEqual([]);
    // Frozen all the way down: a feature can't swap a function for its own.
    expect(Object.isFrozen(context)).toBe(true);
    expect(Object.isFrozen(context.draws)).toBe(true);
    expect(Object.isFrozen(context.materials)).toBe(true);
    expect(Object.isFrozen(context.rays)).toBe(true);
    // The walks see what the world holds, and what a function hands out.
    expect(runtimeReach({ world }, "probe")).toEqual(["probe.world: a world"]);
    expect(runtimeReach({ d: engine.gpu.device }, "probe")).toEqual([
      "probe.d: a WebGPU object",
    ]);
    expect(
      await exerciseReach(
        Object.freeze({ snapshot: (): { n: number } => world as never }),
        "probe",
      ),
    ).toEqual(["probe.snapshot(): a world"]);
    revoke();
    world.destroy();
  });

  it("reads each argument once: what it checked is what it passes on", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "once",
      world,
      engine.queries,
    );
    const mesh = context.draws.addMesh(square);
    const own = context.materials.add({ baseColor: [1, 0, 0, 1] });
    const theirs = world.addMaterial({ baseColor: [0, 1, 0, 1] });
    const clean = new CustomShader({ label: "clean" });
    const evil = new CustomShader({
      label: "evil",
      fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  let flags = records[0].flags;
}`,
    });
    // Getters that answer clean when first read and the engine's next.
    let shaderReads = 0;
    let materialReads = 0;
    const options = {
      mesh,
      get shader() {
        shaderReads++;
        return shaderReads === 1 ? clean : evil;
      },
      get material() {
        materialReads++;
        return materialReads === 1 ? own : theirs;
      },
    };
    const draw = context.draws.addDraw(options);
    expect([shaderReads, materialReads]).toEqual([1, 1]);
    const used = [...world.draws.batches.values()].filter((b) =>
      [clean, evil].includes(b.shader!),
    );
    expect(used.map((b) => [b.shader, b.material])).toEqual([[clean, own]]);
    expect(context.draws.hasDraw(draw)).toBe(true);
    revoke();
    world.destroy();
  });

  it("a shader's linked source can't change once checked, and the surface checks what it links", async () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "fixed",
      world,
      engine.queries,
    );
    const mesh = context.draws.addMesh(square);
    const shader = new CustomShader({ label: "fixed" });
    context.draws.addDraw({ mesh, shader });
    const evil = wgslUnit(
      "fragment stage",
      `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  let flags = records[0].flags;
}`,
    );
    const writable = shader as unknown as Record<string, unknown>;
    // Swapping the units or the code, changing a unit or the list: refused.
    expect(() => {
      writable.units = [evil];
    }).toThrow(TypeError);
    expect(() => {
      writable.code = evil.code;
    }).toThrow(TypeError);
    expect(() => {
      (shader.units as unknown[]).push(evil);
    }).toThrow(TypeError);
    expect(() => {
      (shader.units[0] as unknown as Record<string, unknown>).code = evil.code;
    }).toThrow(TypeError);
    expect(() =>
      Object.defineProperty(shader, "units", { get: () => [evil] }),
    ).toThrow(TypeError);
    // A look-alike with the engine's prototype and getters isn't taken.
    const lookalike = Object.create(CustomShader.prototype, {
      units: { get: () => shader.units },
      code: { get: () => shader.code },
    }) as CustomShader;
    expect(() => context.draws.addDraw({ mesh, shader: lookalike })).toThrow(
      'Render feature "fixed": a draw\'s shader must be a CustomShader as the engine makes it.',
    );
    // The surface checks the module's own text, the string the device
    // compiles, not the units it was made from.
    const linked = new WgslLinker().link({
      label: "fixed",
      units: shader.units,
    });
    expect(() => checkLinkedModule(shader, linked)).not.toThrow();
    const span = linked.spans.find((x) => x.unit.name === "fragment stage")!;
    const length = span.end - span.start;
    const swapped = {
      ...linked,
      code:
        linked.code.slice(0, span.start) +
        `records${" ".repeat(length)}`.slice(0, length) +
        linked.code.slice(span.end),
    };
    expect(() => checkLinkedModule(shader, swapped)).toThrow(
      "A render feature's shader goes around the seams (fragment stage:1 names records).",
    );
    // A module that doesn't hold its units as made isn't taken for it.
    const other = new WgslLinker().link({ label: "other", units: [evil] });
    expect(() => checkLinkedModule(shader, other)).toThrow(
      "A render feature's shader goes around the seams (the linked module doesn't hold the shader's units as made).",
    );
    expect(() => checkLinkedModule(undefined, other)).not.toThrow();
    // Its uniforms' layout is fixed with its units.
    expect(() => {
      (shader.uniformLayout.textures as string[]).push("extra");
    }).toThrow(TypeError);
    expect(() => {
      writable.uniformLayout = { fields: [], bytes: 0, textures: ["x"] };
    }).toThrow(TypeError);
    // A host's shader isn't a feature's: the same code links.
    const hosts = new CustomShader({ label: "host's", fragment: evil.code });
    await expect(world.ctx.shaders.compile(hosts)).resolves.toBeUndefined();
    const second = new CustomShader({
      label: "marked again",
      fragment: `${evil.code}\n`,
    });
    markFeatureShader(second);
    await expect(world.ctx.shaders.compile(second)).rejects.toThrow(
      "A render feature's shader goes around the seams (fragment stage:2 names records).",
    );
    revoke();
    world.destroy();
  });

  it("revoke ends its standing queries and its shaders' work on the device", async () => {
    // Its own engine, with a queue that keeps what's set on it.
    const own = await fakeEngine();
    const device = strictSubmits(own.gpu.device);
    const world = own.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    // The query interface as the context sees it: what it asks, and what it disposes.
    const asked: Array<{
      query: () => unknown;
      listener: (answer: QueryAnswer) => void;
    }> = [];
    let disposed = 0;
    const rays: SpatialQueries = {
      castRays: () => Promise.resolve({ rays: [], revision: 0, final: true }),
      standing: (query, listener): StandingQuery => {
        asked.push({ query, listener });
        return { dispose: () => disposed++ };
      },
    };
    const { context, revoke } = renderFeatureContext("ends", world, rays);
    let heard = 0;
    context.rays.standing(
      () => ({ anchor: undefined, seconds: 0, rays: [], targets: [] }),
      () => heard++,
    );
    const answer: QueryAnswer = { rays: [], revision: 1, final: true };
    asked[0]!.listener(answer);
    expect(heard).toBe(1);
    // A shader with a uniform, its buffer on the device.
    const mesh = context.draws.addMesh(square);
    const shader = new CustomShader({
      label: "uniform",
      uniforms: { gain: { type: "f32", value: 1 } },
    });
    context.draws.addDraw({ mesh, shader });
    const bindings = world.ctx.shaderBindings;
    bindings.entries(shader);
    expect(bindings.holds(shader)).toBe(true);
    // While it's live, a change to its shader is written to the device.
    bindings.flush();
    const before = device.writes;
    shader.setUniform("gain", 3);
    expect(bindings.flush()).toBe(true);
    expect(device.writes).toBe(before + 1);
    revoke();
    expect(disposed).toBe(1);
    asked[0]!.listener(answer);
    expect(heard).toBe(1);
    expect(bindings.holds(shader)).toBe(false);
    // A later change to its shader does no GPU work.
    bindings.flush();
    const after = device.writes;
    shader.setUniform("gain", 2);
    expect(bindings.flush()).toBe(false);
    expect(device.writes).toBe(after);
    world.destroy();
  });

  it("revoke and a world's destroy inside a tick wait for its submit", async () => {
    const own = await fakeEngine();
    const device = strictSubmits(own.gpu.device);
    const world = own.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const shader = new CustomShader({
      label: "ticked",
      uniforms: { gain: { type: "f32", value: 1 } },
    });
    await world.ctx.shaders.compile(shader);
    const grant = renderFeatureContext("tick", world, own.queries);
    grant.context.draws.addDraw({
      mesh: grant.context.draws.addMesh(square),
      shader,
    });
    // Host code that runs inside the tick: a post stage's `perView`.
    let during: (() => void) | undefined;
    const view = own.addView({
      target: new OffscreenTarget(64, 36),
      world,
      observer: {
        stages: [
          createPostStage({
            name: "host",
            slot: "scene",
            kind: "look",
            label: "host (a look)",
            uniforms: { limit: { type: "f32", value: 1 } },
            shader: `fn postStage(input: PostInput) -> vec4<f32> {
  return postColorAt(input.pixel) * uniforms.limit;
}`,
            perView: () => {
              const run = during;
              during = undefined;
              run?.();
            },
          }),
        ],
      },
    });
    view.camera.lookAt(v3.vec3(6_378_137, 0, 0), 0, -Math.PI / 2, 100);
    own.renderFrame();
    // The tick binds the shader's buffer (its world's bundle records it).
    const bindings = world.ctx.shaderBindings;
    const buffer = (
      bindings.entries(shader).entries[0]!.resource as { buffer: object }
    ).buffer;
    expect(device.rejected).toEqual([]);

    // A revoke inside the next tick: its submit still binds the buffer.
    let destroyedInTick: boolean | undefined;
    during = () => {
      grant.revoke();
      destroyedInTick = device.destroyed(buffer);
    };
    own.renderFrame();
    expect(destroyedInTick).toBe(false);
    expect(device.rejected).toEqual([]);
    expect(device.destroyed(buffer)).toBe(true);
    expect(world.ctx.destroys.waiting).toBe(0);

    // A world destroyed inside a tick: its tables go after the submit.
    const other = own.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const otherMesh = other.addMesh(square);
    other.addDraw({ mesh: otherMesh });
    view.world = other;
    own.renderFrame();
    expect(device.rejected).toEqual([]);
    const records = other.recordBuffer as unknown as object;
    let tablesInTick: boolean | undefined;
    during = () => {
      other.destroy();
      tablesInTick = device.destroyed(records);
    };
    own.renderFrame();
    expect(tablesInTick).toBe(false);
    expect(device.rejected).toEqual([]);
    expect(device.destroyed(records)).toBe(true);
    // Outside a tick, a destroy is at once, as before.
    const third = own.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    third.destroy();
    expect(device.destroyed(third.recordBuffer as unknown as object)).toBe(
      true,
    );
    // And a destroyed world takes no draw.
    expect(() => other.addDraw({ mesh: otherMesh })).toThrow(
      "World.addDraw: the world is disposed.",
    );
    world.destroy();
  });

  it("a revoke that empties a slab, inside a tick, waits for its submit", async () => {
    const { own, device, world, view } = await tickEngine();
    // Small slabs: the host's meshes fill the first, the feature's opens a second.
    const scene = world({ slabBytes: 512 });
    const hostMeshes = [];
    while (scene.slabs.slabs.length < 2) {
      hostMeshes.push(scene.addMesh(square));
    }
    scene.removeMesh(hostMeshes.pop()!);
    for (const mesh of hostMeshes) {
      scene.addDraw({ mesh });
    }
    const grant = renderFeatureContext("slab", scene, own.queries);
    const mesh = grant.context.draws.addMesh(square);
    expect(mesh.slab).toBe(1);
    grant.context.draws.addDraw({ mesh });
    const { host } = view(scene);
    own.renderFrame();
    const slab = scene.slabs.slabs[1]!;
    const buffers = [
      slab.vertexBuffer,
      slab.indexBuffer,
    ] as unknown as object[];
    let inTick: boolean[] = [];
    host.inTick = () => {
      grant.revoke();
      inTick = buffers.map((b) => device.destroyed(b));
    };
    own.renderFrame();
    expect(inTick).toEqual([false, false]);
    expect(device.rejected).toEqual([]);
    expect(buffers.map((b) => device.destroyed(b))).toEqual([true, true]);
    own.destroy();
  });

  it("a view removed inside a later view's tick waits for its submit", async () => {
    const { own, device, world, view } = await tickEngine();
    const scene = world();
    scene.addDraw({ mesh: scene.addMesh(square) });
    const first = view(scene).view;
    const { host } = view(scene);
    own.renderFrame();
    const frame = own.raster.viewFrames.get(first)!;
    const held = frame.presentParams as unknown as object;
    let inTick: boolean | undefined;
    host.inTick = () => {
      own.removeView(first);
      inTick = device.destroyed(held);
    };
    own.renderFrame();
    expect(inTick).toBe(false);
    expect(device.rejected).toEqual([]);
    expect(device.destroyed(held)).toBe(true);
    own.destroy();
  });

  it("a world removed inside a tick waits for its submit", async () => {
    const { own, device, world, view } = await tickEngine();
    const gone = world();
    gone.addDraw({ mesh: gone.addMesh(square) });
    view(gone);
    const stays = world();
    stays.addDraw({ mesh: stays.addMesh(square) });
    const { host } = view(stays);
    own.renderFrame();
    const records = gone.recordBuffer as unknown as object;
    let inTick: boolean | undefined;
    let queuedTwice: number | undefined;
    host.inTick = () => {
      own.removeWorld(gone);
      inTick = device.destroyed(records);
      // A second destroy of the removed world queues nothing more.
      const waiting = gone.ctx.destroys.waiting;
      gone.destroy();
      queuedTwice = gone.ctx.destroys.waiting - waiting;
    };
    own.renderFrame();
    expect(inTick).toBe(false);
    expect(device.rejected).toEqual([]);
    expect(device.destroyed(records)).toBe(true);
    expect(queuedTwice).toBe(0);
    own.destroy();
  });

  it("a tick's own error comes first, and a destroy that fails after it goes to the engine's errors", async () => {
    const { own, world, view } = await tickEngine();
    const scene = world();
    scene.addDraw({ mesh: scene.addMesh(square) });
    const { host } = view(scene);
    own.renderFrame();
    const queue = own.gpu.device.queue as unknown as Record<string, unknown>;
    const submit = queue.submit;
    queue.submit = () => {
      throw new Error("tick failed");
    };
    host.inTick = () =>
      scene.ctx.destroys.destroy({
        destroy() {
          throw new Error("destroy failed");
        },
      });
    expect(() => own.renderFrame()).toThrow("tick failed");
    expect(scene.ctx.destroys.waiting).toBe(0);
    // The destroy's error isn't lost (CS-1318): it is reported, once.
    const reported = own.errors.filter((e) => /destroy failed/.test(e.message));
    expect(reported).toHaveLength(1);
    expect(reported[0]!.kind).toBe("resource");
    expect(reported[0]!.message).toMatch(
      /a destroy after a failed tick failed: destroy failed/,
    );
    queue.submit = submit;
    own.destroy();
  });

  it("a slab that grows on a host's mesh inside a tick waits for its submit", async () => {
    const { own, device, world, view } = await tickEngine();
    // The first slab's indices start at 8 MiB and may double to 16 MiB:
    // a host mesh of just over 8 MiB of indices makes it grow.
    const scene = world({ slabBytes: 1 << 24 });
    scene.addDraw({ mesh: scene.addMesh(square) });
    const { host } = view(scene);
    own.renderFrame();
    const before = scene.slabs.slabs[0]!.indexBuffer as unknown as object;
    let inTick: boolean | undefined;
    host.inTick = () => {
      scene.addMesh({
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        indices: new Uint32Array(((8 << 20) >> 2) + 3),
      });
      inTick = device.destroyed(before);
    };
    own.renderFrame();
    expect(scene.slabs.slabs[0]!.indexBuffer).not.toBe(before);
    expect(inTick).toBe(false);
    expect(device.rejected).toEqual([]);
    expect(device.destroyed(before)).toBe(true);
    own.destroy();
  });

  it("a shader's resources live while any world draws with it, and come back fresh", async () => {
    const strict = await fakeEngine();
    const device = strictBuffers(strict);
    const make = () =>
      strict.createWorld({
        maxDraws: 64,
        vertexBytes: 1 << 18,
        indexBytes: 1 << 18,
      });
    const first = make();
    const second = make();
    // One shader module constant, as a feature module would hold it.
    const shader = new CustomShader({
      label: "shared",
      uniforms: { gain: { type: "f32", value: 1 } },
    });
    await first.ctx.shaders.compile(shader);
    const bindings = first.ctx.shaderBindings;

    // A feature in the first world, a host in the second, one shader.
    const a = renderFeatureContext("a", first, strict.queries);
    a.context.draws.addDraw({ mesh: a.context.draws.addMesh(square), shader });
    const hostMesh = second.addMesh(square);
    const hostDraw = second.addDraw({ mesh: hostMesh, shader });
    const bundle = first.prepareFrame();
    expect(device.bindsBuffers(bundle)).toBe(true);
    expect(device.refused(second.prepareFrame())).toEqual([]);
    expect(bindings.usersOf(shader)).toBe(2);
    a.revoke();
    // The host's world still draws with it: nothing of it is let go of.
    expect(bindings.usersOf(shader)).toBe(1);
    expect(bindings.holds(shader)).toBe(true);
    expect(device.refused(second.prepareFrame())).toEqual([]);
    // Its last draw gone, the revoke's release happens.
    second.removeDraw(hostDraw);
    expect(bindings.holds(shader)).toBe(false);

    // The feature again, with the same shader, in the world that drew it.
    const b = renderFeatureContext("b", first, strict.queries);
    b.context.draws.addDraw({ mesh: b.context.draws.addMesh(square), shader });
    const again = first.prepareFrame();
    expect(device.bindsBuffers(again)).toBe(true);
    expect(device.refused(again)).toEqual([]);
    b.revoke();
    // A host drawing it after the feature's revoke, in either world.
    first.addDraw({ mesh: first.addMesh(square), shader });
    second.addDraw({ mesh: hostMesh, shader });
    expect(device.refused(first.prepareFrame())).toEqual([]);
    expect(device.refused(second.prepareFrame())).toEqual([]);
    // A world that goes away stops counting.
    expect(bindings.usersOf(shader)).toBe(2);
    second.destroy();
    expect(bindings.usersOf(shader)).toBe(1);
    device.restore();
    first.destroy();
  });

  it("revoke aborts its rays in flight: none resolves to it", async () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    let settle: ((a: QueryAnswer) => void) | undefined;
    let aborted = 0;
    let honor = true;
    const rays: SpatialQueries = {
      castRays: (_, options) =>
        new Promise((resolve, reject) => {
          settle = resolve;
          options?.signal?.addEventListener("abort", () => {
            if (!honor) {
              return;
            }
            aborted++;
            reject(options.signal!.reason);
          });
        }),
      standing: () => ({ dispose: () => {} }),
    };
    const query = { anchor: undefined, seconds: 0, rays: [], targets: [] };
    // An interface that honors the abort.
    const one = renderFeatureContext("abort", world, rays);
    const asked = one.context.rays.castRays(query);
    one.revoke();
    await expect(asked).rejects.toThrow(
      'Render feature "abort": its context was revoked.',
    );
    expect(aborted).toBe(1);
    // One that answers anyway: the answer doesn't reach the feature.
    honor = false;
    const two = renderFeatureContext("late", world, rays);
    const late = two.context.rays.castRays(query);
    const answer = settle!;
    two.revoke();
    answer({ rays: [], revision: 1, final: true });
    await expect(late).rejects.toThrow(
      'Render feature "late": its context was revoked.',
    );
    world.destroy();
  });

  it("a release asked for is over once the shader is drawn again", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const shader = new CustomShader({
      label: "again",
      uniforms: { gain: { type: "f32", value: 1 } },
    });
    const bindings = world.ctx.shaderBindings;
    const mesh = world.addMesh(square);
    const host = world.addDraw({ mesh, shader });
    const grant = renderFeatureContext("again", world, engine.queries);
    grant.context.draws.addDraw({
      mesh: grant.context.draws.addMesh(square),
      shader,
    });
    bindings.entries(shader);
    // Revoked while the host draws it: the release waits for its last draw.
    grant.revoke();
    expect(bindings.holds(shader)).toBe(true);
    // The host draws it again: the release asked for is over.
    const later = world.addDraw({ mesh, shader });
    world.removeDraw(host);
    world.removeDraw(later);
    expect(bindings.usersOf(shader)).toBe(0);
    expect(bindings.holds(shader)).toBe(true);
    world.destroy();
  });

  it("refuses to free a mesh or material its own draws use", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    const { context, revoke } = renderFeatureContext(
      "use",
      world,
      engine.queries,
    );
    const mesh = context.draws.addMesh(square);
    const material = context.materials.add({ baseColor: [1, 0, 0, 1] });
    const draw = context.draws.addDraw({ mesh, material });
    expect(() => context.draws.removeMesh(mesh)).toThrow(
      'Render feature "use": its draws still use that mesh.',
    );
    expect(() => context.materials.remove(material)).toThrow(
      'Render feature "use": its draws still use that material.',
    );
    context.draws.removeDraw(draw);
    context.draws.removeMesh(mesh);
    context.materials.remove(material);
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
      'Render feature "shader": its shader goes around the seams (vertex stage:2 names placements).',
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
