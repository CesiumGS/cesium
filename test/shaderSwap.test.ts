// Changing a model's shader without a frame of the default material
// (`ModelPlacement.setShader` with `swap: "whenReady"`, CS-71). The engine
// runs on the fake device of test/fakeGpu.ts, its shader cache's pipelines
// are made when the test says, and frames are rendered by hand.
//
// A plain `setShader` moves the draw to the new shader's batch at once, and
// the draw uses the engine's stand-in until the pipelines are made
// (`World.ready` says no). A swap keeps the draw in its batch, asks for the
// new shader's pipelines of every pass the batch is drawn in
// (render/world/surfaceKeys.ts, the list the bundles use too), and moves the
// draw in one step once the ones some view draws with are made.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import { setDrawRoute } from "../packages/core/src/scene/world/draws.ts";
import { MaterialFlags } from "../packages/core/src/render/layout.ts";
import type { RouteVariant } from "../packages/core/src/scene/routeVariant.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { ModelPlacement } from "../packages/core/src/scene/gltfModel.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { fakeEngine, installGpuGlobals } from "./fakeGpu.ts";

installGpuGlobals();
const { ShaderCache } =
  await import("../packages/core/src/scene/ShaderCache.ts");

const R = 6_378_137;

/** One triangle, one draw, the default material. */
function triangle(): GltfAsset {
  return {
    meshes: [
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
      },
    ],
    materials: [],
    textures: [],
    images: [],
    draws: [{ mesh: 0, material: -1, matrix: m4.mat4() }],
    featureTables: [],
    warnings: [],
  };
}

const shaderOf = (name: string) =>
  new CustomShader({
    label: name,
    fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) { /* ${name} */ }`,
  });

describe("ModelPlacement.setShader with swap: whenReady", () => {
  let engine: Engine;
  let view: View;
  let placement: ModelPlacement;
  const pipeline = {} as GPURenderPipeline;
  /** Pipelines the cache asked to make, by shader label and key, and what finishes them. */
  let asked: Map<string, () => void>;
  /** Shaders whose compile fails, by label. */
  let broken: Set<string>;
  /** Pipelines that fail to be made, as `shader/key`. */
  let failing: Set<string>;
  /** Of those, the ones that fail to compile over a route only. */
  let brokenRouted: Set<string>;

  const shaders = {
    a: shaderOf("a"),
    b: shaderOf("b"),
    c: shaderOf("c"),
    bad: shaderOf("bad"),
  };
  const route = { id: 1, key: "r1", label: "r1" } as unknown as RouteVariant;
  const labelOf = (code: string) =>
    Object.entries(shaders).find(([, s]) => s.code === code)![0];

  beforeEach(async () => {
    asked = new Map();
    broken = new Set();
    brokenRouted = new Set();
    failing = new Set();
    engine = await fakeEngine();
    view = engine.addView({
      target: new OffscreenTarget(64, 64),
      world: engine.createWorld(),
      observer: { exposure: { ev100: 15 } },
    });
    view.camera.lookAt(v3.vec3(R, 0, 0), 0, -Math.PI / 2, 100);
    // Pipelines are made when the test says.
    view.world!.ctx.shaders = new ShaderCache(async (shader, route) => {
      const label = shader ? labelOf(shader.code) : "engine";
      if (broken.has(label) && (!route || brokenRouted.has(label))) {
        throw new Error(`${label} does not compile`);
      }
      return (key) =>
        new Promise<GPURenderPipeline>((resolve, reject) => {
          if (failing.has(`${label}/${key}`)) {
            reject(new Error(`${label}/${key} is refused`));
            return;
          }
          asked.set(`${label}${route ? `@${route.key}` : ""}/${key}`, () =>
            resolve(pipeline),
          );
        });
    }, view.world!.ctx.errors);
    placement = engine
      .uploadModel(view.world!, triangle())
      .place({ modelMatrix: m4.mat4() });
  });
  afterEach(() => {
    engine.stop();
  });

  const world = () => view.world!;
  const draw = () => placement.draws[0]!;
  const batch = () => world().draws.drawBatches[draw().index]!;
  /** Whether the last recording drew the draw's batch with the engine's stand-in (`World.ready` also says no while a frame is still to record). */
  const standIn = () =>
    [...world().raster.pipelineGaps.values()].some((gaps) => gaps.has(batch()));
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

  /** One frame, then what resolves between frames. */
  async function frame(): Promise<void> {
    engine.renderFrame();
    await flush();
    await flush();
  }

  /** Makes every pipeline asked of the shader so far, over frames, until none is asked. */
  async function make(label: string): Promise<void> {
    for (let round = 0; round < 8; round++) {
      let any = false;
      for (const [name, finish] of [...asked]) {
        if (name.startsWith(`${label}/`) || name.startsWith(`${label}@`)) {
          asked.delete(name);
          finish();
          any = true;
        }
      }
      await frame();
      if (!any && round > 2) {
        return;
      }
    }
  }

  /** The placement drawing with `a`, its pipelines made. */
  async function settledOn(shader: CustomShader, label: string) {
    placement.setShader(shader);
    await make(label);
    expect(batch().shader).toBe(shader);
    expect(world().ready([draw()])).toBe(true);
  }

  /** Whether a swap is waiting. */
  const swapping = () =>
    (placement as unknown as { swap: { pending: boolean } }).swap.pending;
  /** The pipelines asked of a shader so far, by key. */
  const keysAsked = (label: string) =>
    [...asked.keys()]
      .filter((k) => k.startsWith(`${label}/`))
      .map((k) => k.slice(label.length + 1));
  /** Makes the pipelines asked of a shader whose key `matches`, over a few frames. */
  async function makeWhere(label: string, matches: (key: string) => boolean) {
    for (let round = 0; round < 3; round++) {
      for (const [name, finish] of [...asked]) {
        const [owner, ...key] = name.split("/");
        if (owner === label && matches(key.join("/"))) {
          asked.delete(name);
          finish();
        }
      }
      await frame();
    }
  }
  const isTranslucent = (key: string) => key.startsWith("translucent");
  /** The draw's material as blended (and, as `SceneItem.opacity` < 1 sets it, blended only). */
  const blend = (only: boolean) => {
    const w = world();
    w.setDrawMaterial(
      draw(),
      w.materialWithFlags(
        w.drawMaterial(draw())!,
        MaterialFlags.alphaBlend | (only ? MaterialFlags.blendedOnly : 0),
      ),
    );
  };

  it("a plain change draws the engine's stand-in until the pipelines are made (the control)", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.b);
    await frame();
    expect(standIn()).toBe(true);
    expect(world().ready([draw()])).toBe(false);
  });

  it("draws the current shader on every tick of a swap, then the new one in one step", async () => {
    await settledOn(shaders.a, "a");
    const seen: Array<{ shader: string; ready: boolean }> = [];
    const watch = async () => {
      await frame();
      seen.push({
        shader: labelOf(batch().shader!.code),
        ready: !standIn(),
      });
    };
    placement.setShader(shaders.b, { swap: "whenReady" });
    expect(batch().shader).toBe(shaders.a);
    await watch();
    await watch();
    // Its pipelines are asked for the passes drawn, and not yet made.
    expect(keysAsked("b")).toEqual(
      expect.arrayContaining(["opaque", "shadow", "prepass", "depth"]),
    );
    expect(batch().shader).toBe(shaders.a);
    for (let i = 0; i < 6; i++) {
      await makeWhere("b", () => true);
      await watch();
    }
    expect(batch().shader).toBe(shaders.b);
    expect(world().ready([draw()])).toBe(true);
    // Never a tick on the stand-in, and the change came once.
    expect(seen).toEqual(seen.map((s) => ({ ...s, ready: true })));
    expect(seen.map((s) => s.shader).join("")).toMatch(/^a+b+$/);
    expect(swapping()).toBe(false);
  });

  it("changes at once when every pipeline is made already", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.b, { swap: "whenReady" });
    await make("b");
    placement.setShader(shaders.a, { swap: "whenReady" });
    await make("a");
    expect(batch().shader).toBe(shaders.a);
    // Back to b, whose pipelines are in the cache: no wait.
    placement.setShader(shaders.b, { swap: "whenReady" });
    expect(batch().shader).toBe(shaders.b);
    expect(swapping()).toBe(false);
  });

  it("only the latest of swaps made before the first is ready wins", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.b, { swap: "whenReady" });
    await frame();
    placement.setShader(shaders.c, { swap: "whenReady" });
    await frame();
    // b would be ready first; it is never drawn.
    await make("b");
    expect(batch().shader).toBe(shaders.a);
    await make("c");
    expect(batch().shader).toBe(shaders.c);
    expect(world().ready([draw()])).toBe(true);
    expect(swapping()).toBe(false);
  });

  it("keeps the current shader when the new one fails to compile, and reports it once", async () => {
    await settledOn(shaders.a, "a");
    broken.add("bad");
    placement.setShader(shaders.bad, { swap: "whenReady" });
    for (let i = 0; i < 6; i++) {
      await frame();
    }
    expect(batch().shader).toBe(shaders.a);
    expect(world().ready([draw()])).toBe(true);
    expect(
      [...engine.errors].filter(
        (e) => e.kind === "shader" && /bad does not compile/.test(e.message),
      ),
    ).toHaveLength(1);
    expect(swapping()).toBe(false);
  });

  it("a swap to the shader it has changes nothing, and ends a swap waiting", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.a, { swap: "whenReady" });
    expect(swapping()).toBe(false);
    placement.setShader(shaders.b, { swap: "whenReady" });
    await frame();
    expect(swapping()).toBe(true);
    // Back to a while b is still being made: b is not swapped in later.
    placement.setShader(shaders.a, { swap: "whenReady" });
    expect(swapping()).toBe(false);
    await make("b");
    expect(batch().shader).toBe(shaders.a);
    expect(world().ready([draw()])).toBe(true);
  });

  it("a plain change ends a swap waiting", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.b, { swap: "whenReady" });
    await frame();
    placement.setShader(shaders.c);
    expect(batch().shader).toBe(shaders.c);
    expect(swapping()).toBe(false);
    await make("b");
    await make("c");
    expect(batch().shader).toBe(shaders.c);
  });

  it("leaks nothing when the placement is removed mid-swap", async () => {
    await settledOn(shaders.a, "a");
    placement.setShader(shaders.b, { swap: "whenReady" });
    await frame();
    expect(swapping()).toBe(true);
    const errors = engine.errors.length;
    placement.remove();
    expect(swapping()).toBe(false);
    // Its pipelines arriving afterwards change nothing and throw nothing.
    await make("b");
    expect(world().hasDraw(placement.draws[0]!)).toBe(false);
    expect(engine.errors.length).toBe(errors);
  });

  describe("every pass the batch is drawn in", () => {
    it("keeps the shader when a pipeline the batch draws with fails, and ignores one it doesn't", async () => {
      await settledOn(shaders.a, "a");
      // A pass it is only asked for beside the others (picks), never waited for.
      failing.add("b/pickSurface");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      await make("b");
      expect(batch().shader).toBe(shaders.b);
      // A pass it draws with.
      failing.add("c/depth");
      placement.setShader(shaders.c, { swap: "whenReady" });
      await frame();
      await make("c");
      expect(batch().shader).toBe(shaders.b);
      expect(swapping()).toBe(false);
      expect(
        [...engine.errors].filter((e) => /c\/depth is refused/.test(e.message)),
      ).toHaveLength(1);
    });

    it("waits for the shader's textures to load", async () => {
      await settledOn(shaders.a, "a");
      let loading = true;
      const bindings = world().ctx.shaderBindings;
      const pending = bindings.pending.bind(bindings);
      bindings.pending = (shader) =>
        shader === shaders.b ? loading : pending(shader);
      placement.setShader(shaders.b, { swap: "whenReady" });
      await make("b");
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(batch().shader).toBe(shaders.a);
      expect(swapping()).toBe(true);
      loading = false;
      await new Promise((resolve) => setTimeout(resolve, 60));
      await frame();
      expect(batch().shader).toBe(shaders.b);
    });

    it("waits for the translucent passes of a blended batch", async () => {
      blend(false);
      await settledOn(shaders.a, "a");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      expect(keysAsked("b").filter(isTranslucent)).toHaveLength(3);
      // Everything but the translucent passes: the swap is not done.
      await makeWhere("b", (key) => !isTranslucent(key));
      expect(batch().shader).toBe(shaders.a);
      expect(swapping()).toBe(true);
      await makeWhere("b", isTranslucent);
      expect(batch().shader).toBe(shaders.b);
    });

    it("waits for the translucent passes of a batch only they draw (opacity under 1)", async () => {
      blend(true);
      await settledOn(shaders.a, "a");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      // The opaque bundles skip it: only the translucent passes are asked.
      expect(keysAsked("b").length).toBeGreaterThan(0);
      expect(keysAsked("b").every(isTranslucent)).toBe(true);
      expect(batch().shader).toBe(shaders.a);
      await makeWhere("b", () => true);
      expect(batch().shader).toBe(shaders.b);
      expect(swapping()).toBe(false);
    });

    it("waits for the clipped pipelines in a world with clips", async () => {
      // A clip set in the world, as the swap reads them.
      const clips = world().clipSets as unknown as Record<string, unknown>;
      clips.inMask = () => [{}];
      clips.setsInMask = () => [];
      await settledOn(shaders.a, "a");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      expect(keysAsked("b")).toContain("opaqueClipped");
      await makeWhere("b", (key) => !key.endsWith("Clipped"));
      expect(batch().shader).toBe(shaders.a);
      await makeWhere("b", () => true);
      expect(batch().shader).toBe(shaders.b);
    });

    it("waits for the translucent passes of every batch in a world with a ghosting clip", async () => {
      const clips = world().clipSets as unknown as Record<string, unknown>;
      clips.inMask = () => [{}];
      clips.setsInMask = () => [{ effect: { kind: "translucent" } }];
      await settledOn(shaders.a, "a");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      await makeWhere("b", (key) => !isTranslucent(key));
      expect(batch().shader).toBe(shaders.a);
      await makeWhere("b", () => true);
      expect(batch().shader).toBe(shaders.b);
    });

    it("waits for the routed pipelines, and keeps the shader when they fail", async () => {
      setDrawRoute(world(), draw(), route);
      placement.setShader(shaders.a);
      await make("a");
      expect(batch().route).toBe(route);
      // Fails to compile over the route only: the unrouted entry is fine.
      broken.add("bad");
      brokenRouted.add("bad");
      placement.setShader(shaders.bad, { swap: "whenReady" });
      for (let i = 0; i < 6; i++) {
        await frame();
      }
      expect(batch().shader).toBe(shaders.a);
      expect(swapping()).toBe(false);
      expect(
        [...engine.errors].filter((e) =>
          /bad does not compile/.test(e.message),
        ),
      ).toHaveLength(1);
      // A good shader waits for its routed pipelines.
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      expect(
        [...asked.keys()].some((k) => k.startsWith(`b@${route.key}/`)),
      ).toBe(true);
      expect(batch().shader).toBe(shaders.a);
      await make("b");
      expect(batch().shader).toBe(shaders.b);
    });

    it("waits for the engine's routed pipelines when swapping a routed model to the default", async () => {
      setDrawRoute(world(), draw(), route);
      await settledOn(shaders.a, "a");
      placement.setShader(undefined, { swap: "whenReady" });
      await frame();
      expect(
        [...asked.keys()].some((k) => k.startsWith(`engine@${route.key}/`)),
      ).toBe(true);
      expect(batch().shader).toBe(shaders.a);
      await make("engine");
      expect(batch().shader).toBeUndefined();
    });

    it("does not wait for a batch whose texture set is broken", async () => {
      await settledOn(shaders.a, "a");
      world().raster.brokenTextureSets.add(batch().textureSet);
      placement.setShader(shaders.b, { swap: "whenReady" });
      // Nothing draws it: nothing to wait for.
      expect(batch().shader).toBe(shaders.b);
      expect(swapping()).toBe(false);
      world().raster.brokenTextureSets.delete(batch().textureSet);
    });

    it("does not wait for a batch no view shows", async () => {
      await settledOn(shaders.a, "a");
      world().setViewMask(draw(), 0);
      await frame();
      placement.setShader(shaders.b, { swap: "whenReady" });
      expect(batch().shader).toBe(shaders.b);
      expect(swapping()).toBe(false);
    });

    it("asks the pick pipelines too, without waiting for them", async () => {
      await settledOn(shaders.a, "a");
      placement.setShader(shaders.b, { swap: "whenReady" });
      await frame();
      expect(keysAsked("b")).toContain("pickSurface");
      await makeWhere("b", (key) => !key.startsWith("pick"));
      expect(batch().shader).toBe(shaders.b);
    });
  });
});
