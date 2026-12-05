import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as v3 from "../packages/core/src/math/vec3.ts";
import {
  MaterialFlags,
  PostStage,
  RENDER_FEATURE_POST_SLOTS,
  RENDER_FEATURE_SCENE_SLOTS,
  createPostStage,
  pickRenderFeatures,
  registerRenderFeature,
  splatPick,
  type RenderFeature,
  type RenderFeatureContext,
  type RenderFeatureDeclarations,
  type RenderFeaturePass,
  type RenderFeatureRegistration,
  type RenderFeatureStageHandle,
  type RenderFeatureStageOptions,
  type SplatSample,
} from "../packages/core/src/index.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { DrawHandle } from "../packages/core/src/scene/world/types.ts";
import { rayJobs } from "../packages/core/src/scene/world/rays.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import { registerEngineRenderFeature } from "../packages/core/src/render/features/registry.ts";
import {
  MAX_FEATURE_PASSES,
  MAX_PASS_DRAWS,
  MAX_STAGE_BYTES,
  MAX_STAGE_UNIFORMS,
  MAX_UNIFORM_NUMBERS,
} from "../packages/core/src/render/features/feature.ts";
import { FEATURE_INLETS } from "../packages/core/src/render/features/inlets.ts";
import { isInlet } from "../packages/core/src/boundary/copyIn.ts";
import { viewFeaturePasses } from "../packages/core/src/render/view/viewFrame.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { rowsFeature, type RowsState } from "./renderFeatures/rowsFeature.ts";
import { splatFeature } from "./renderFeatures/splatFeature.ts";

/**
 * Render features register their passes in named slots, declared for picks,
 * rays and shadows (CS-848; packages/core/src/render/features/). The
 * features here are modules outside `src/` (test/renderFeatures/), as an
 * outside module's would be: the API is public from alpha.1 (CS-841 B).
 */

const SAMPLE = new URL("./fixtures/sources/sampleKind.ts", import.meta.url);

// The engine's page compiler for user Slang (`CustomShader.fromSlang`),
// without Slang's WebAssembly build: its WGSL is a plain fragment stage.
vi.mock("../packages/core/src/scene/slang.ts", () => ({
  compileSlang: async () => ({
    wgsl: "fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}",
    controls: [],
    uniforms: {},
  }),
}));
const NO_QUERIES: RenderFeatureDeclarations = {
  ids: "none",
  rays: "skipped",
  shadows: "none",
};
const SURFACES: RenderFeatureDeclarations = {
  ids: "surfaces",
  rays: "skipped",
  shadows: "casts",
};
const ON_THE_GROUND = 6_378_137;
const PASS_THROUGH = `fn postStage(input: PostInput) -> vec4<f32> {
  return postColorAt(input.pixel);
}`;
const BLENDED_ONLY = MaterialFlags.alphaBlend | MaterialFlags.blendedOnly;

/** What a test feature made through its context: a blended-only draw, and an opaque one if it may. */
interface Made {
  readonly context: RenderFeatureContext;
  readonly blended: DrawHandle;
  readonly draw: DrawHandle | undefined;
  readonly plain: number;
  readonly glass: number;
}

/** A feature over the context, whose passes the test gives per view. */
function feature(
  id: string,
  declares: Partial<RenderFeatureDeclarations> | undefined,
  passes: (made: Made) => readonly RenderFeaturePass[] = () => [],
  hooks: { destroyed?: () => void; made?: (made: Made) => void } = {},
): RenderFeature {
  return {
    id,
    renderer: "webgpu",
    declares: declares as RenderFeatureDeclarations,
    create(context) {
      const { draws, materials } = context;
      const mesh = draws.addMesh(createBox());
      const glass = materials.add({
        baseColor: [1, 1, 1, 0.5],
        flags: BLENDED_ONLY,
      });
      const origin = new Float64Array([ON_THE_GROUND, 0, 0]);
      const opaque =
        declares?.ids === "surfaces" && declares.shadows === "casts";
      const plain = opaque ? materials.add({ baseColor: [1, 1, 1, 1] }) : 0;
      const made: Made = {
        context,
        blended: draws.addDraw({ mesh, material: glass, origin }),
        draw: opaque
          ? draws.addDraw({ mesh, material: plain, origin })
          : undefined,
        plain,
        glass,
      };
      hooks.made?.(made);
      return {
        register(slots) {
          for (const pass of passes(made)) {
            slots.add(pass);
          }
        },
        dispose() {
          hooks.destroyed?.();
        },
      };
    },
  };
}

/** A post pass with these stage options. */
const post = (
  name: string,
  stage: RenderFeatureStageOptions,
  slot: "scene" | "exposed" | "display" = "scene",
): RenderFeaturePass => ({
  slot,
  name,
  reads: ["color"],
  writes: ["color"],
  stage,
});
const TINT: RenderFeatureStageOptions = {
  kind: "look",
  label: "tint (a look)",
  shader: PASS_THROUGH,
};

/**
 * Each batch's material drawn from now on, by the label of the render
 * pass, or the render bundle ("bundle:<label>"), that drew it.
 */
function recordDraws(
  engine: Engine,
  world: World,
): Array<{ pass: string; material: number }> {
  const seen: Array<{ pass: string; material: number }> = [];
  const labels = new WeakMap<object, string>();
  const device = engine.ctx.device;
  const make = device.createCommandEncoder.bind(device);
  device.createCommandEncoder = ((d?: GPUCommandEncoderDescriptor) => {
    const encoder = make(d);
    const begin = encoder.beginRenderPass.bind(encoder);
    encoder.beginRenderPass = (descriptor: GPURenderPassDescriptor) => {
      const pass = begin(descriptor);
      labels.set(pass, descriptor.label ?? "");
      return pass;
    };
    return encoder;
  }) as typeof device.createCommandEncoder;
  const makeBundle = device.createRenderBundleEncoder.bind(device);
  device.createRenderBundleEncoder = (d: GPURenderBundleEncoderDescriptor) => {
    const bundle = makeBundle(d);
    labels.set(bundle, `bundle:${d.label ?? ""}`);
    return bundle;
  };
  const args = world.raster.drawArguments;
  const draw = args.drawBatch.bind(args);
  args.drawBatch = ((pass, batch, ...rest) => {
    seen.push({
      pass: labels.get(pass) ?? "?",
      material: (batch as unknown as { material: number }).material,
    });
    return draw(pass, batch, ...rest);
  }) as typeof args.drawBatch;
  return seen;
}

/** An engine, a world and a view of it on the fake device. */
async function scene(): Promise<{ engine: Engine; world: World; view: View }> {
  const engine = await fakeEngine();
  const world = engine.createWorld();
  const view = engine.addView({
    target: new OffscreenTarget(64, 48),
    world,
  });
  view.camera.lookAt(v3.vec3(ON_THE_GROUND, 0, 0), 0, -Math.PI / 2, 100);
  return { engine, world, view };
}

describe("render features declare what they do for queries", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    engine = await fakeEngine();
    world = engine.createWorld();
  });
  afterEach(() => engine.destroy());

  it("refuses a feature that declares none of the three: nothing is defaulted", () => {
    expect(() =>
      registerRenderFeature(engine, world, feature("silent", undefined)),
    ).toThrow(/declares nothing: say whether it writes IDs/);
    expect(() =>
      registerRenderFeature(engine, world, feature("empty", {})),
    ).toThrow(/doesn't declare `ids`, `rays`, `shadows`/);
  });

  it.each(["ids", "rays", "shadows"] as const)(
    "refuses one that leaves out `%s`, naming it",
    (left) => {
      const declares: Partial<RenderFeatureDeclarations> = { ...NO_QUERIES };
      delete declares[left];
      expect(() =>
        registerRenderFeature(engine, world, feature(`no-${left}`, declares)),
      ).toThrow(new RegExp(`doesn't declare \`${left}\`;`));
    },
  );

  it("refuses declarations the contract doesn't know", () => {
    const bad: Array<[Partial<RenderFeatureDeclarations>, RegExp]> = [
      [{ ...NO_QUERIES, ids: "all" as never }, /`ids` is "surfaces", "none"/],
      [
        { ...NO_QUERIES, rays: {} as never },
        /`rays` is "skipped" or an adapter/,
      ],
      [
        { ...NO_QUERIES, shadows: true as never },
        /`shadows` is "casts" or "none"/,
      ],
    ];
    bad.forEach(([declares, error], i) => {
      expect(() =>
        registerRenderFeature(engine, world, feature(`bad-${i}`, declares)),
      ).toThrow(error);
    });
  });

  it("holds the declarations as given, frozen, with a ray adapter or a skip", () => {
    const adapter = {
      kind: "adapter" as const,
      castRay: () => ({ t: 0.5, accuracy: 0.1 }),
    };
    const registration = registerRenderFeature(
      engine,
      world,
      feature("adapted", { ...SURFACES, rays: adapter }),
    );
    expect(registration.declares.ids).toBe("surfaces");
    expect(registration.declares.shadows).toBe("casts");
    expect(registration.declares.rays).not.toBe(adapter);
    expect(Object.isFrozen(registration.declares)).toBe(true);
    const rays = registration.declares.rays;
    expect(rays !== "skipped" && rays.castRay([0, 0, 0], [1, 0, 0])).toEqual({
      t: 0.5,
      accuracy: 0.1,
    });
  });

  it("refuses another renderer and a second feature of one ID over a world", () => {
    expect(() =>
      registerRenderFeature(engine, world, {
        ...feature("gl", NO_QUERIES),
        renderer: "webgl2" as never,
      }),
    ).toThrow(/its renderer is "webgpu"/);
    registerRenderFeature(engine, world, feature("once", NO_QUERIES));
    expect(() =>
      registerRenderFeature(engine, world, feature("once", NO_QUERIES)),
    ).toThrow(/one with that ID is registered over this world/);
    // Another world takes it.
    registerRenderFeature(
      engine,
      engine.createWorld(),
      feature("once", NO_QUERIES),
    );
  });
});

describe("a render feature registers on a live world of its engine, on a device that can run it", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    ({ engine, world } = await scene());
  });
  afterEach(() => engine.destroy());

  it("refuses a destroyed world, and another engine's", async () => {
    const gone = engine.createWorld();
    engine.removeWorld(gone);
    expect(() =>
      registerRenderFeature(engine, gone, feature("late", NO_QUERIES)),
    ).toThrow(/registers over a live world of this engine/);
    const other = await fakeEngine();
    try {
      expect(() =>
        registerRenderFeature(
          engine,
          other.createWorld(),
          feature("foreign", NO_QUERIES),
        ),
      ).toThrow(/registers over a live world of this engine/);
    } finally {
      other.destroy();
    }
  });

  it("refuses an engine whose device can't run a WebGPU render feature", () => {
    const device = engine.device;
    Object.defineProperty(engine, "device", {
      value: { ...device, kind: "webgl2" },
      configurable: true,
    });
    try {
      expect(() =>
        registerRenderFeature(engine, world, feature("gl", NO_QUERIES)),
      ).toThrow(
        /this engine's device \(webgl2\) can't run a WebGPU render feature/,
      );
    } finally {
      Object.defineProperty(engine, "device", {
        value: device,
        configurable: true,
      });
    }
  });

  it("refuses user Slang the engine compiled in the page to a public feature, and takes it from an engine-internal one", async () => {
    const fromPage = await CustomShader.fromSlang("// user Slang");
    const wgsl = new CustomShader({
      wgsl: "fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}",
    });
    const draws: Record<string, () => unknown> = {};
    const shaded = (id: string): RenderFeature => ({
      ...feature(id, SURFACES),
      create({ draws: d, materials }) {
        const mesh = d.addMesh(createBox());
        const material = materials.add({ baseColor: [1, 1, 1, 1] });
        const origin = new Float64Array([ON_THE_GROUND, 0, 0]);
        draws[`${id}:page`] = () =>
          d.addDraw({ mesh, material, origin, shader: fromPage });
        draws[`${id}:wgsl`] = () =>
          d.addDraw({ mesh, material, origin, shader: wgsl });
        return { register() {}, dispose() {} };
      },
    });
    registerRenderFeature(engine, world, shaded("public"));
    registerEngineRenderFeature(engine, world, shaded("internal"));
    expect(() => draws["public:page"]!()).toThrow(
      /never user Slang the engine compiled in the page/,
    );
    expect(() => draws["public:wgsl"]!()).not.toThrow();
    expect(() => draws["internal:page"]!()).not.toThrow();
  });
});

describe("the registrar's and the stage handle's inlets", () => {
  let engine: Engine;
  let world: World;
  let view: View;
  beforeEach(async () => {
    ({ engine, world, view } = await scene());
  });
  afterEach(() => engine.destroy());

  const refusals = () =>
    engine.errors.filter((e) => e.kind === "resource").map((e) => e.message);

  it("each member has its outcome as data: a byte budget, a throw on refusal, a throw after its container ends", () => {
    let registrar: object | undefined;
    let handle: object | undefined;
    registerRenderFeature(engine, world, {
      ...feature("annotated", NO_QUERIES),
      create: () => ({
        register(slots) {
          registrar = slots;
          handle = slots.add(post("tint", TINT));
        },
        dispose() {},
      }),
    });
    engine.renderFrame();
    const members = [
      ...Object.keys(registrar!).map((m) => `RenderFeaturePassRegistrar.${m}`),
      ...Object.keys(handle!).map((m) => `RenderFeatureStageHandle.${m}`),
    ].sort();
    expect(
      Object.values(FEATURE_INLETS)
        .map((spec) => spec.name)
        .sort(),
    ).toEqual(members);
    for (const member of [
      ...Object.values(registrar!),
      ...Object.values(handle!),
    ]) {
      expect(isInlet(member)).toBe(true);
    }
    for (const { outcome } of Object.values(FEATURE_INLETS)) {
      expect(outcome.bytes).toBeGreaterThanOrEqual(0);
      expect(outcome.refusal).toBe("throw");
      expect(outcome.afterEnd).toBe("throw");
    }
  });

  it("a registrar kept past its register call throws, and a stage handle kept past its feature's end throws", () => {
    let registrar: RenderFeaturePassRegistrarLike | undefined;
    let handle: RenderFeatureStageHandle | undefined;
    const registration = registerRenderFeature(engine, world, {
      ...feature("kept", NO_QUERIES),
      create: () => ({
        register(slots) {
          registrar = slots;
          handle = slots.add(post("tint", TINT));
        },
        dispose() {},
      }),
    });
    engine.renderFrame();
    expect(() => registrar!.add(post("late", TINT))).toThrow(
      "RenderFeaturePassRegistrar.add: its register call returned.",
    );
    handle!.setEnabled(true);
    registration.dispose();
    expect(() => handle!.setUniform("x", 1)).toThrow(
      "RenderFeatureStageHandle.setUniform: its feature has ended.",
    );
    expect(() => handle!.setEnabled(false)).toThrow(
      "RenderFeatureStageHandle.setEnabled: its feature has ended.",
    );
  });

  it("refuses what is over its byte budget or its counts, before copying it", () => {
    const big = "x".repeat(MAX_STAGE_BYTES / 2);
    const many = Object.fromEntries(
      Array.from({ length: MAX_STAGE_UNIFORMS + 1 }, (_, i) => [
        `u${i}`,
        { type: "f32" as const },
      ]),
    );
    const cases: Array<[string, (made: Made) => RenderFeaturePass[], RegExp]> =
      [
        [
          "big",
          () => [post("x", { ...TINT, shader: `${PASS_THROUGH}//${big}` })],
          /text \(kind, label, WGSL and uniform names\) is over \d+ bytes/,
        ],
        [
          "names",
          () => [
            post("x", {
              ...TINT,
              uniforms: {
                [`n${"x".repeat(MAX_STAGE_BYTES / 2)}`]: { type: "f32" },
              },
            }),
          ],
          /text \(kind, label, WGSL and uniform names\) is over \d+ bytes/,
        ],
        [
          "kind",
          () => [
            post("x", { ...TINT, kind: "k".repeat(MAX_STAGE_BYTES) as never }),
          ],
          // Past the call's budget: refused by the boundary as it's read.
          /RenderFeaturePassRegistrar\.add: pass\.stage\.kind is longer than its bound/,
        ],
        [
          "uniforms",
          () => [post("x", { ...TINT, uniforms: many })],
          /pass\.stage\.uniforms is longer than its bound/,
        ],
        [
          "numbers",
          () => [
            post("x", {
              ...TINT,
              uniforms: {
                m: {
                  type: "mat4x4f",
                  value: new Array(MAX_UNIFORM_NUMBERS + 1).fill(0),
                },
              },
            }),
          ],
          /pass\.stage\.uniforms\[\*\]\.value is longer than its bound/,
        ],
        [
          "draws",
          ({ blended }) => [
            {
              slot: "translucent",
              name: "x",
              reads: ["depth"],
              writes: ["color"],
              draws: new Array(MAX_PASS_DRAWS + 1).fill(blended),
            },
          ],
          /pass\.draws is longer than its bound/,
        ],
        [
          "passes",
          () =>
            Array.from({ length: MAX_FEATURE_PASSES + 1 }, (_, i) =>
              post(`p${i}`, TINT),
            ),
          new RegExp(`adds over ${MAX_FEATURE_PASSES} passes`),
        ],
      ];
    for (const [id, passes] of cases) {
      registerRenderFeature(engine, world, feature(id, NO_QUERIES, passes));
    }
    engine.renderFrame();
    const found = refusals();
    expect(found).toHaveLength(cases.length);
    cases.forEach(([id, , error], i) => {
      expect(found[i]).toContain(`"${id}"`);
      expect(found[i]).toMatch(error);
    });
    expect(viewFeaturePasses(engine, view).stages).toEqual([]);
  });

  it("the stage handle refuses a uniform's value past a mat4x4f's numbers", () => {
    let handle: RenderFeatureStageHandle | undefined;
    registerRenderFeature(engine, world, {
      ...feature("handled", NO_QUERIES),
      create: () => ({
        register(slots) {
          handle = slots.add(
            post("tint", {
              ...TINT,
              uniforms: { gain: { type: "f32", value: 1 } },
            }),
          );
        },
        dispose() {},
      }),
    });
    engine.renderFrame();
    expect(() =>
      handle!.setUniform("gain", new Array(MAX_UNIFORM_NUMBERS + 1).fill(0)),
    ).toThrow(
      "RenderFeatureStageHandle.setUniform: value is longer than its bound.",
    );
  });
});

type RenderFeaturePassRegistrarLike = {
  add(pass: RenderFeaturePass): RenderFeatureStageHandle | undefined;
};

describe("a feature's context holds its draws to its declarations", () => {
  let engine: Engine;
  let world: World;
  let view: View;
  beforeEach(async () => {
    ({ engine, world, view } = await scene());
  });
  afterEach(() => engine.destroy());

  it("refuses a material that isn't blended only, the default among them, to a feature that doesn't write IDs and cast shadows", () => {
    let made: Made | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("unpickable", NO_QUERIES, () => [], { made: (m) => (made = m) }),
    );
    const { draws, materials } = made!.context;
    const mesh = draws.addMesh(createBox());
    const origin = new Float64Array([ON_THE_GROUND, 0, 0]);
    const opaque = materials.add({ baseColor: [1, 0, 0, 1] });
    const blendedOnlyNot = materials.add({
      baseColor: [1, 0, 0, 0.5],
      flags: MaterialFlags.alphaBlend,
    });
    const refused = /draws only with a material that is blended only/;
    expect(() => draws.addDraw({ mesh, origin })).toThrow(refused);
    expect(() => draws.addDraw({ mesh, origin, material: opaque })).toThrow(
      refused,
    );
    expect(() =>
      draws.addDraw({ mesh, origin, material: blendedOnlyNot }),
    ).toThrow(refused);
    // Moving a listed translucent draw to an opaque material is refused too.
    expect(() => draws.setMaterial(made!.blended, opaque)).toThrow(refused);
    expect(() => draws.setMaterial(made!.blended, 0)).toThrow(refused);
  });

  it("lets a feature that writes IDs and casts shadows draw opaque", () => {
    let made: Made | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("solid", SURFACES, () => [], { made: (m) => (made = m) }),
    );
    expect(made!.draw).toBeDefined();
    made!.context.draws.setMaterial(made!.blended, made!.plain);
  });

  it("draws an unpickable, shadowless feature in the translucent passes alone, never the opaque, depth, pick or shadow passes; a surfaces feature with the surfaces", () => {
    let none: Made | undefined;
    let solid: Made | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("none", NO_QUERIES, () => [], { made: (m) => (none = m) }),
    );
    registerRenderFeature(
      engine,
      world,
      feature("solid", SURFACES, () => [], { made: (m) => (solid = m) }),
    );
    // The glass of both features is one material: interned by its values.
    expect(none!.glass).toBe(solid!.glass);
    const seen = recordDraws(engine, world);
    view.pick(32, 24);
    engine.renderFrame();
    engine.renderFrame();
    const by = (material: number) =>
      seen.filter((s) => s.material === material).map((s) => s.pass);
    const glass = by(none!.glass);
    expect(glass.length).toBeGreaterThan(0);
    expect(glass.every((pass) => pass.startsWith("translucent."))).toBe(true);
    const plain = by(solid!.plain);
    expect(plain).toContain("bundle:world.bundle");
    expect(plain.some((pass) => pass.startsWith("translucent."))).toBe(false);
  });

  it("refuses lines to a feature that doesn't write IDs and cast shadows: the opaque pass draws them whatever their material", () => {
    const line = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0]),
      indices: new Uint32Array([0, 1]),
      topology: "line-list" as const,
    };
    const origin = new Float64Array([ON_THE_GROUND, 0, 0]);
    let none: Made | undefined;
    let solid: Made | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("none", NO_QUERIES, () => [], { made: (m) => (none = m) }),
    );
    const noneMesh = none!.context.draws.addMesh(line);
    expect(() =>
      none!.context.draws.addDraw({
        mesh: noneMesh,
        material: none!.glass,
        origin,
      }),
    ).toThrow(
      /a line mesh draws in the opaque pass, which writes the ID target/,
    );
    // Why: a surfaces feature's lines, blended only, draw with the opaque
    // surfaces, never in the translucent passes.
    const held: { lines?: DrawHandle } = {};
    registerRenderFeature(
      engine,
      world,
      feature(
        "solid",
        SURFACES,
        () => [
          {
            slot: "translucent",
            name: "lines",
            reads: ["depth"],
            writes: ["color"],
            draws: [held.lines!],
          },
        ],
        { made: (m) => (solid = m) },
      ),
    );
    const lineGlass = solid!.context.materials.add({
      baseColor: [0, 1, 0, 0.5],
      flags: BLENDED_ONLY,
    });
    held.lines = solid!.context.draws.addDraw({
      mesh: solid!.context.draws.addMesh(line),
      material: lineGlass,
      origin,
    });
    const seen = recordDraws(engine, world);
    engine.renderFrame();
    const drawnIn = seen
      .filter((x) => x.material === lineGlass)
      .map((x) => x.pass);
    expect(drawnIn).toContain("bundle:world.bundle");
    expect(drawnIn.some((pass) => pass.startsWith("translucent."))).toBe(false);
    // And it can't be listed in the translucent slot.
    expect(
      engine.errors.filter((e) => e.kind === "resource").map((e) => e.message),
    ).toEqual([
      expect.stringMatching(
        /"solid".*translucent slot is of triangles: lines can't blend/,
      ),
    ]);
  });

  it("leaves a feature that rays skip out of every cast, and keeps one with an adapter in", () => {
    let skipped: Made | undefined;
    let adapted: Made | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("skipped", NO_QUERIES, () => [], { made: (m) => (skipped = m) }),
    );
    registerRenderFeature(
      engine,
      world,
      feature(
        "adapted",
        {
          ...NO_QUERIES,
          rays: { kind: "adapter", castRay: () => undefined },
        },
        () => [],
        { made: (m) => (adapted = m) },
      ),
    );
    engine.renderFrame();
    const ray = {
      origin: [ON_THE_GROUND + 10, 0, 0],
      direction: [-1, 0, 0],
      maxDistance: 20,
    };
    const records = new Set<number>();
    for (const jobs of rayJobs(world, [ray], {}).values()) {
      for (let j = 0; j < jobs.length; j += 4) {
        records.add(jobs[j + 1]!);
      }
    }
    expect(records.has(adapted!.blended.index)).toBe(true);
    expect(records.has(skipped!.blended.index)).toBe(false);
  });
});

describe("render features' passes in named slots", () => {
  let engine: Engine;
  let world: World;
  let view: View;
  beforeEach(async () => {
    ({ engine, world, view } = await scene());
  });
  afterEach(() => engine.destroy());

  const passes = () => engine.raster.viewFrames.get(view)!.graph.compile();
  const refusals = () =>
    engine.errors.filter((e) => e.kind === "resource").map((e) => e.message);

  it("names the slots: the scene's, then the post slots", () => {
    expect([...RENDER_FEATURE_SCENE_SLOTS]).toEqual([
      "opaque",
      "translucent",
      "ground",
      "overlay",
    ]);
    expect([...RENDER_FEATURE_POST_SLOTS]).toEqual([
      "scene",
      "exposed",
      "display",
    ]);
  });

  it("places each slot's passes where buildViewFrame puts the slot, whatever order they register in", () => {
    // Registered post, then translucent, then opaque.
    registerRenderFeature(
      engine,
      world,
      feature("post", NO_QUERIES, () => [post("tint", TINT)]),
    );
    registerRenderFeature(
      engine,
      world,
      feature("glass", NO_QUERIES, ({ blended }) => [
        {
          slot: "translucent",
          name: "glass",
          reads: ["depth"],
          writes: ["color"],
          draws: [blended],
        },
      ]),
    );
    registerRenderFeature(
      engine,
      world,
      feature("solid", SURFACES, ({ draw }) => [
        {
          slot: "opaque",
          name: "solid",
          reads: [],
          writes: ["depth", "color", "ids"],
          draws: [draw!],
        },
      ]),
    );
    engine.renderFrame();
    expect(refusals()).toEqual([]);
    const placed = viewFeaturePasses(engine, view);
    expect(
      placed.scene.map((p) => [p.feature, p.slot, p.name, p.drawnIn]),
    ).toEqual([
      ["solid", "opaque", "solid", "opaque"],
      ["glass", "translucent", "glass", "translucent"],
    ]);
    expect(placed.stages.map((s) => [s.name, s.slot])).toEqual([
      ["post.tint", "scene"],
    ]);
    const list = passes();
    const at = (name: string) => list.indexOf(name);
    expect(at("opaque")).toBeGreaterThanOrEqual(0);
    expect(at("opaque")).toBeLessThan(at("translucent"));
    // The post slot's stage runs in the chain, after the meter and before the present pass.
    expect(at("meter")).toBeLessThan(at("post.post.tint"));
    expect(at("post.post.tint")).toBeLessThan(at("present"));
  });

  it("refuses a pass that declares other reads or writes than its slot's, by an engine error, and keeps the view drawing", () => {
    registerRenderFeature(
      engine,
      world,
      feature("liar", NO_QUERIES, ({ blended }) => [
        {
          slot: "translucent",
          name: "glass",
          reads: [],
          writes: ["color", "depth"],
          draws: [blended],
        },
      ]),
    );
    engine.renderFrame();
    expect(refusals()).toEqual([
      expect.stringMatching(
        /"liar": its passes in a view are refused: .*declares what that slot reads \(depth\) and writes \(color\)/,
      ),
    ]);
    expect(viewFeaturePasses(engine, view).scene).toEqual([]);
    expect(passes()).toContain("translucent");
  });

  it("refuses a draw in a slot its material doesn't put it in", () => {
    registerRenderFeature(
      engine,
      world,
      feature("opaque-in-translucent", SURFACES, ({ draw }) => [
        {
          slot: "translucent",
          name: "x",
          reads: ["depth"],
          writes: ["color"],
          draws: [draw!],
        },
      ]),
    );
    registerRenderFeature(
      engine,
      world,
      feature("blended-in-opaque", SURFACES, ({ blended }) => [
        {
          slot: "opaque",
          name: "x",
          reads: [],
          writes: ["color", "depth", "ids"],
          draws: [blended],
        },
      ]),
    );
    engine.renderFrame();
    const found = refusals();
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(
      /"opaque-in-translucent".*translucent slot has a material that is blended only/,
    );
    expect(found[1]).toMatch(
      /"blended-in-opaque".*opaque slot has a material that isn't blended only/,
    );
  });

  it("refuses the ground and overlay slots by name until the engine has their passes", () => {
    for (const slot of ["ground", "overlay"] as const) {
      registerRenderFeature(
        engine,
        world,
        feature(slot, NO_QUERIES, ({ blended }) => [
          {
            slot,
            name: "x",
            reads: ["depth"],
            writes: ["color"],
            draws: [blended],
          },
        ]),
      );
    }
    engine.renderFrame();
    const found = refusals();
    expect(found[0]).toMatch(/the ground slot takes no pass: .*CS-555/);
    expect(found[1]).toMatch(
      /the overlay slot takes no pass: .*after tone mapping/,
    );
  });

  it("refuses a draw that isn't its own, a slot that isn't one, and a repeated name", () => {
    const other = world.addDraw({
      mesh: world.addMesh(createBox()),
      origin: new Float64Array([ON_THE_GROUND, 0, 0]),
    });
    const glass = (blended: DrawHandle, name = "x"): RenderFeaturePass => ({
      slot: "translucent",
      name,
      reads: ["depth"],
      writes: ["color"],
      draws: [blended],
    });
    const cases: Array<[string, (made: Made) => RenderFeaturePass[], RegExp]> =
      [
        // Not a draw a feature's context made: the boundary's brand refuses it.
        [
          "borrower",
          () => [glass(other)],
          /pass\.draws\[\*\] has the wrong type/,
        ],
        [
          "nowhere",
          ({ blended }) => [
            {
              slot: "underground" as never,
              name: "x",
              reads: [],
              writes: [],
              draws: [blended],
            },
          ],
          /pass\.slot isn't one of the values it takes/,
        ],
        [
          "twice",
          ({ blended }) => [glass(blended), glass(blended)],
          /a pass of that name in this view/,
        ],
      ];
    for (const [id, passes] of cases) {
      registerRenderFeature(engine, world, feature(id, NO_QUERIES, passes));
    }
    engine.renderFrame();
    const found = refusals();
    expect(found).toHaveLength(cases.length);
    cases.forEach(([id, , error], i) => {
      expect(found[i]).toContain(`"${id}"`);
      expect(found[i]).toMatch(error);
    });
  });

  it("keeps two features' stage names apart: a pass's name has no dot, and the views keep drawing", () => {
    // "a" + "b.c" and "a.b" + "c" would both be "a.b.c".
    registerRenderFeature(
      engine,
      world,
      feature("a", NO_QUERIES, () => [post("b.c", TINT)]),
    );
    registerRenderFeature(
      engine,
      world,
      feature("a.b", NO_QUERIES, () => [post("c", TINT)]),
    );
    expect(() => engine.renderFrame()).not.toThrow();
    expect(() => engine.renderFrame()).not.toThrow();
    expect(refusals()).toEqual([
      expect.stringMatching(/"a": .*a pass's name has no "\." in it/),
    ]);
    expect(
      viewFeaturePasses(engine, view).stages.map((stage) => stage.name),
    ).toEqual(["a.b.c"]);
    expect(passes()).toContain("post.a.b.c");
  });

  it("hands every feature, and every splat pick, one frozen view info", () => {
    const told: unknown[] = [];
    const picked: unknown[] = [];
    registerRenderFeature(engine, world, {
      ...feature("meddler", NO_QUERIES),
      create: () => ({
        register(_, info) {
          told.push(Reflect.set(info, "viewBit", 999));
          told.push(Reflect.set(info, "width", 1));
        },
        dispose() {},
      }),
    });
    registerRenderFeature(engine, world, {
      ...feature("after", NO_QUERIES),
      create: () => ({
        register(_, info) {
          told.push({ ...info });
        },
        dispose() {},
      }),
    });
    registerRenderFeature(
      engine,
      world,
      splatFeature((pixel) => {
        picked.push({ ...pixel.view });
        return [];
      }),
    );
    engine.renderFrame();
    pickRenderFeatures(engine, view, 1, 1);
    const truth = { width: 64, height: 48, viewBit: engine.viewBit(view) };
    expect(told).toEqual([false, false, truth]);
    expect(picked).toEqual([truth]);
  });

  it("asks a view's passes of the world it shows: a view moved to another world drops the old world's", () => {
    registerRenderFeature(
      engine,
      world,
      feature("post", NO_QUERIES, ({ blended }) => [
        post("tint", TINT),
        {
          slot: "translucent",
          name: "glass",
          reads: ["depth"],
          writes: ["color"],
          draws: [blended],
        },
      ]),
    );
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).stages).toHaveLength(1);
    expect(passes()).toContain("post.post.tint");
    view.world = engine.createWorld();
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view)).toEqual({ scene: [], stages: [] });
    expect(passes()).not.toContain("post.post.tint");
  });

  it("asks every view's passes before any world prepares its tick", () => {
    const second = engine.addView({
      target: new OffscreenTarget(32, 24),
      world,
    });
    second.camera.lookAt(v3.vec3(ON_THE_GROUND, 0, 0), 0, -Math.PI / 2, 50);
    const order: string[] = [];
    registerRenderFeature(engine, world, {
      ...feature("order", NO_QUERIES),
      create: () => ({
        register: () => void order.push("register"),
        dispose() {},
      }),
    });
    const prepare = world.prepareFrame.bind(world);
    vi.spyOn(world, "prepareFrame").mockImplementation(() => {
      order.push("prepare");
      return prepare();
    });
    engine.renderFrame();
    expect(order).toEqual(["register", "register", "prepare"]);
  });

  it("disposes: ends its instance, revokes its context, and its passes and draws leave the view", () => {
    let destroyed = 0;
    let made: Made | undefined;
    const registration = registerRenderFeature(
      engine,
      world,
      feature(
        "glass",
        NO_QUERIES,
        ({ blended }) => [
          {
            slot: "translucent",
            name: "glass",
            reads: ["depth"],
            writes: ["color"],
            draws: [blended],
          },
        ],
        { destroyed: () => destroyed++, made: (m) => (made = m) },
      ),
    );
    const handle = { ...made!.blended };
    expect(world.hasDraw(handle)).toBe(true);
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).scene).toHaveLength(1);
    registration.dispose();
    registration.dispose();
    expect(destroyed).toBe(1);
    expect(() => made!.context.materials.add({})).toThrow(
      /its context was revoked/,
    );
    expect(world.hasDraw(handle)).toBe(false);
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).scene).toEqual([]);
  });

  it("ends a world's features with the world, and every feature with the engine", async () => {
    const other = engine.createWorld();
    const ended: string[] = [];
    for (const [id, over] of [
      ["here", world],
      ["there", other],
    ] as const) {
      registerRenderFeature(
        engine,
        over,
        feature(id, NO_QUERIES, () => [], {
          destroyed: () => ended.push(id),
        }),
      );
    }
    engine.removeWorld(other);
    expect(ended).toEqual(["there"]);
    engine.destroy();
    expect(ended).toEqual(["there", "here"]);
    engine = await fakeEngine(); // for afterEach
  });
});

describe("a world ends what it contains: newest first, and past one that throws", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    ({ engine, world } = await scene());
  });
  afterEach(() => engine.destroy());

  it("ends two features in one world newest first, each context revoked", () => {
    const ended: string[] = [];
    const contexts: RenderFeatureContext[] = [];
    for (const id of ["first", "second", "third"]) {
      registerRenderFeature(
        engine,
        world,
        feature(id, NO_QUERIES, () => [], {
          destroyed: () => ended.push(id),
          made: (m) => contexts.push(m.context),
        }),
      );
    }
    engine.removeWorld(world);
    expect(ended).toEqual(["third", "second", "first"]);
    for (const context of contexts) {
      expect(() => context.materials.add({})).toThrow(
        /its context was revoked/,
      );
    }
  });

  it("goes on past a feature whose dispose throws: reported, the rest end, its context is revoked, and the world's state goes", () => {
    const ended: string[] = [];
    let thrower: RenderFeatureContext | undefined;
    registerRenderFeature(
      engine,
      world,
      feature("older", NO_QUERIES, () => [], {
        destroyed: () => ended.push("older"),
      }),
    );
    registerRenderFeature(
      engine,
      world,
      feature("thrower", NO_QUERIES, () => [], {
        destroyed: () => {
          ended.push("thrower");
          throw new Error("no way out");
        },
        made: (m) => (thrower = m.context),
      }),
    );
    expect(() => engine.removeWorld(world)).not.toThrow();
    expect(ended).toEqual(["thrower", "older"]);
    expect(world.destroyed).toBe(true);
    expect(() => thrower!.materials.add({})).toThrow(/its context was revoked/);
    expect(
      engine.errors.filter((e) => e.kind === "resource").map((e) => e.message),
    ).toEqual([
      expect.stringMatching(/"thrower": its dispose threw: no way out/),
    ]);
  });

  it("goes on past a child of the world that throws as it ends, reported", () => {
    const ended: string[] = [];
    world.contain({ dispose: () => ended.push("first") });
    world.contain({
      dispose() {
        ended.push("thrower");
        throw new Error("child failed");
      },
    });
    world.contain({ dispose: () => ended.push("last") });
    expect(() => world.destroy()).not.toThrow();
    expect(ended).toEqual(["last", "thrower", "first"]);
    expect(world.destroyed).toBe(true);
    expect(
      engine.errors.filter((e) => e.kind === "resource").map((e) => e.message),
    ).toEqual([
      expect.stringMatching(
        /World.destroy: something the world contains threw as it ended: child failed/,
      ),
    ]);
  });
});

describe("a feature whose create registers over its own world", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    ({ engine, world } = await scene());
  });
  afterEach(() => engine.destroy());

  it("is refused when its create registers a second feature of its ID, and the inner one stays the world's alone", () => {
    const ended: string[] = [];
    let inner: RenderFeatureRegistration | undefined;
    expect(() =>
      registerRenderFeature(engine, world, {
        ...feature("twin", NO_QUERIES),
        create(context) {
          inner = registerRenderFeature(engine, world, {
            ...feature("twin", NO_QUERIES, () => [], {
              destroyed: () => ended.push("inner"),
            }),
          });
          return { register() {}, dispose: () => ended.push("outer") };
        },
      }),
    ).toThrow(/one with that ID is registered over this world/);
    // The outer instance was let go of; the inner is the world's one, and
    // lives in the one slot.
    expect(ended).toEqual(["outer"]);
    expect(inner).toBeDefined();
    engine.renderFrame();
    expect(engine.errors.filter((e) => e.kind === "resource")).toEqual([]);
    inner!.dispose();
    expect(ended).toEqual(["outer", "inner"]);
  });

  it("is refused when its create ends the world", () => {
    expect(() =>
      registerRenderFeature(engine, world, {
        ...feature("doomed", NO_QUERIES),
        create() {
          engine.removeWorld(world);
          return { register() {}, dispose() {} };
        },
      }),
    ).toThrow(/its world ended while it was being created/);
  });
});

describe("a post slot's pass is plain options the engine copies, checks and builds a stage from", () => {
  let engine: Engine;
  let world: World;
  let view: View;
  beforeEach(async () => {
    ({ engine, world, view } = await scene());
  });
  afterEach(() => engine.destroy());

  const passes = () => engine.raster.viewFrames.get(view)!.graph.compile();
  const refusals = () =>
    engine.errors.filter((e) => e.kind === "resource").map((e) => e.message);

  it("builds the stage itself: changing the options after `add`, in that tick or a later one, reaches nothing", () => {
    const options: Record<string, unknown> = { ...TINT };
    const pass = post("tint", options as never) as unknown as Record<
      string,
      unknown
    >;
    const peeked: unknown[] = [];
    const peek = (info: unknown) => peeked.push(info);
    let ticks = 0;
    registerRenderFeature(engine, world, {
      ...feature("late", NO_QUERIES),
      create: () => ({
        register(slots) {
          slots.add(pass as never);
          // After the check: the view, an unbounded loop, another slot.
          Reflect.set(options, "perView", peek);
          Reflect.set(options, "allowUnboundedLoops", true);
          Reflect.set(
            options,
            "shader",
            "fn postStage(input: PostInput) -> vec4<f32> { loop {} }",
          );
          Reflect.set(pass, "slot", "display");
          ticks++;
        },
        dispose() {},
      }),
    });
    engine.renderFrame();
    // A later tick, with the options still changed.
    Reflect.set(options, "perView", peek);
    engine.renderFrame();
    expect(ticks).toBeGreaterThan(0);
    expect(refusals()).toEqual([]);
    const [stage] = viewFeaturePasses(engine, view).stages;
    expect(stage).toBeInstanceOf(PostStage);
    expect(stage!.perView).toBeUndefined();
    expect(stage!.slot).toBe("scene");
    expect(passes()).not.toContain("post.perView");
    expect(peeked).toEqual([]);
  });

  it("keeps one stage for the same options across asks, so the graph isn't rebuilt", () => {
    const registration = registerRenderFeature(
      engine,
      world,
      feature("steady", NO_QUERIES, () => [post("tint", { ...TINT })]),
    );
    engine.renderFrame();
    const graph = engine.raster.viewFrames.get(view)!.graph;
    const [stage] = viewFeaturePasses(engine, view).stages;
    registration.refresh();
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).stages[0]).toBe(stage);
    expect(engine.raster.viewFrames.get(view)!.graph).toBe(graph);
  });

  it("gives back a handle to the stage's uniforms and whether it runs", () => {
    let handle: RenderFeatureStageHandle | undefined;
    registerRenderFeature(engine, world, {
      ...feature("handled", NO_QUERIES),
      create: () => ({
        register(slots) {
          handle = slots.add(
            post("tint", {
              ...TINT,
              uniforms: { gain: { type: "f32", value: 1 } },
            }),
          );
        },
        dispose() {},
      }),
    });
    engine.renderFrame();
    const [stage] = viewFeaturePasses(engine, view).stages;
    expect(Object.isFrozen(handle)).toBe(true);
    handle!.setUniform("gain", 2);
    expect(stage!.uniformData.getFloat32(0, true)).toBe(2);
    handle!.setEnabled(false);
    expect(stage!.enabled).toBe(false);
  });

  it.each<[string, () => unknown, RegExp]>([
    // The boundary reads a stage as a record of its own fields, and refuses
    // any field a feature's stage doesn't take: it would reach past its slot.
    [
      "a PostStage",
      () => createPostStage({ name: "s", slot: "scene", ...TINT }),
      /pass\.stage has a field it doesn't take/,
    ],
    [
      "a perView",
      () => ({ ...TINT, perView: () => {} }),
      /pass\.stage has a field it doesn't take/,
    ],
    [
      "allowUnboundedLoops",
      () => ({ ...TINT, allowUnboundedLoops: true }),
      /pass\.stage has a field it doesn't take/,
    ],
    [
      "passes with storage",
      () => ({
        kind: "look",
        label: "x",
        passes: [
          {
            name: "p",
            shader: PASS_THROUGH,
            storage: [{ name: "glareRecords", type: "array<u32>" }],
          },
        ],
      }),
      /pass\.stage has a field it doesn't take/,
    ],
    [
      "reads of depth or IDs",
      () => ({ ...TINT, reads: ["depth", "ids"] }),
      /pass\.stage has a field it doesn't take/,
    ],
    [
      "a getter",
      () =>
        Object.defineProperty({ kind: "look", label: "x" }, "shader", {
          get: () => PASS_THROUGH,
          enumerable: true,
        }),
      /pass\.stage\.shader is an accessor, not data/,
    ],
    [
      "a shader that binds its own",
      () => ({
        ...TINT,
        shader: `@group(1) @binding(9) var<uniform> mine: vec4<f32>;\n${PASS_THROUGH}`,
      }),
      /declares its own `@group`/,
    ],
    [
      "an unbounded loop",
      () => ({
        ...TINT,
        shader:
          "fn postStage(input: PostInput) -> vec4<f32> { loop { } return vec4<f32>(0.0); }",
      }),
      /loop/,
    ],
  ])("refuses %s", (_, stage, error) => {
    registerRenderFeature(
      engine,
      world,
      feature("refused", NO_QUERIES, () => [post("x", stage() as never)]),
    );
    engine.renderFrame();
    expect(refusals()).toEqual([expect.stringMatching(error)]);
    expect(viewFeaturePasses(engine, view).stages).toEqual([]);
  });

  it("copies a forged PostStage's own fields as plain options: the engine builds its own stage from the copy, and never reads what is planted on its prototype", () => {
    const planted: string[] = [];
    const proto = Object.create(PostStage.prototype) as object;
    for (const name of ["kind", "label", "shader", "uniforms", "extra"]) {
      Object.defineProperty(proto, name, {
        get() {
          planted.push(name);
          return "from the prototype";
        },
        configurable: true,
      });
    }
    const forged = Object.create(proto) as object;
    for (const [name, value] of Object.entries(TINT)) {
      Object.defineProperty(forged, name, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    registerRenderFeature(
      engine,
      world,
      feature("forged", NO_QUERIES, () => [post("x", forged as never)]),
    );
    engine.renderFrame();
    expect(refusals()).toEqual([]);
    const [stage] = viewFeaturePasses(engine, view).stages;
    expect(stage).toBeInstanceOf(PostStage);
    expect(stage).not.toBe(forged);
    expect(planted).toEqual([]);
  });

  it("checks a feature's stage names again when the view's own stages change", () => {
    registerRenderFeature(
      engine,
      world,
      feature("later", NO_QUERIES, () => [post("tint", TINT)]),
    );
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).stages).toHaveLength(1);
    view.observer = {
      stages: [createPostStage({ name: "later.tint", slot: "scene", ...TINT })],
    };
    engine.renderFrame();
    expect(viewFeaturePasses(engine, view).stages).toEqual([]);
    expect(refusals()).toEqual([
      expect.stringMatching(
        /"later.tint": .*the name of one of the view's own/,
      ),
    ]);
  });

  it("leaves out a feature's stage named as one of the view's own, reported", () => {
    view.observer = {
      stages: [createPostStage({ name: "named.tint", slot: "scene", ...TINT })],
    };
    registerRenderFeature(
      engine,
      world,
      feature("named", NO_QUERIES, () => [post("tint", TINT)]),
    );
    engine.renderFrame();
    expect(refusals()).toEqual([
      expect.stringMatching(
        /"named.tint": a render feature's stage has the name/,
      ),
    ]);
    expect(viewFeaturePasses(engine, view).stages).toEqual([]);
  });
});

describe("a sample render feature draws custom rows in the translucent slot, on the fake device", () => {
  let engine: Engine;
  let world: World;
  let view: View;
  beforeEach(async () => {
    ({ engine, world, view } = await scene());
    engine.sources.registerKind({ id: "sample", module: SAMPLE });
  });
  afterEach(() => engine.destroy());

  const rows = (count: number, at = 0) => ({
    key: "a",
    count,
    columns: {
      x: Float64Array.from({ length: count }, () => ON_THE_GROUND + 15),
      y: Float64Array.from({ length: count }, (_, i) => at + i * 5),
      z: new Float64Array(count),
    },
  });

  /** A content of the sample kind, open and placed in `into`. */
  async function placed(id: string, into: World = world) {
    const content = await engine.open(
      { url: `https://data.test/${id}.sample` },
      { id },
    );
    const item = into.add(content);
    return { content, item };
  }

  it("is handed the rows its custom sink holds in content placed in its world, and the translucent passes draw them against the opaque pass's depth", async () => {
    // A mesh the rows are tested against: opaque, drawn by the opaque pass.
    const meshMaterial = world.addMaterial({ baseColor: [0.5, 0.5, 0.5, 1] });
    world.addDraw({
      mesh: world.addMesh(createBox()),
      material: meshMaterial,
      origin: new Float64Array([ON_THE_GROUND, 0, 0]),
      model: new Float64Array([
        20, 0, 0, 0, 0, 20, 0, 0, 0, 0, 20, 0, 0, 0, 0, 1,
      ]) as never,
    });
    const state: RowsState = { material: -1, draws: [], syncs: 0 };
    registerRenderFeature(engine, world, rowsFeature(state));
    const { content } = await placed("rows");
    engine.renderFrame();
    expect(state.syncs).toBe(0); // nothing in its sink yet
    content.rows.sinks().custom("test:rows").put(rows(3));
    expect(state.syncs).toBe(0); // routed at the tick, not at the put

    const groups: GPUBindGroupDescriptor[] = [];
    const device = engine.ctx.device;
    const createBindGroup = device.createBindGroup.bind(device);
    device.createBindGroup = (d: GPUBindGroupDescriptor) => {
      groups.push(d);
      return createBindGroup(d);
    };
    const seen = recordDraws(engine, world);
    engine.renderFrame();
    expect(state.syncs).toBe(1);
    expect(state.draws).toHaveLength(3);
    const placedPasses = viewFeaturePasses(engine, view).scene;
    expect(
      placedPasses.map((p) => [p.feature, p.slot, p.drawnIn, p.draws.length]),
    ).toEqual([["test:rows", "translucent", "translucent", 3]]);

    const frame = engine.raster.viewFrames.get(view)!;
    const rowsIn = seen
      .filter((s) => s.material === state.material)
      .map((s) => s.pass);
    const meshIn = seen
      .filter((s) => s.material === meshMaterial)
      .map((s) => s.pass);
    // The rows: drawn by the translucent passes alone, in the tick they came.
    expect(rowsIn.length).toBeGreaterThan(0);
    expect(rowsIn.every((pass) => pass.startsWith("translucent."))).toBe(true);
    // The mesh: by the opaque passes, never the translucent ones.
    expect(meshIn.length).toBeGreaterThan(0);
    expect(meshIn.some((pass) => pass.startsWith("translucent."))).toBe(false);
    // The translucent passes test against the depth the opaque pass wrote.
    const translucent = groups.filter((g) => g.label === "translucent");
    expect(translucent.length).toBeGreaterThan(0);
    for (const group of translucent) {
      expect([...group.entries].find((e) => e.binding === 2)?.resource).toBe(
        frame.depthView,
      );
    }
    const list = frame.graph.compile();
    expect(list.indexOf("opaque")).toBeLessThan(list.indexOf("translucent"));

    // Rows gone: its draws go, and so does its pass.
    content.rows.sinks().custom("test:rows").remove("a");
    engine.renderFrame();
    expect(state.draws).toEqual([]);
    expect(viewFeaturePasses(engine, view).scene).toEqual([]);
  });

  it("a put into a custom sink bumps an on-demand engine's rows revision", async () => {
    registerRenderFeature(
      engine,
      world,
      rowsFeature({ material: -1, draws: [], syncs: 0 }),
    );
    const { content } = await placed("wakes");
    engine.renderFrame();
    const before = engine.scene.revisions.get("rows");
    content.rows.sinks().custom("test:rows").put(rows(1));
    expect(engine.scene.revisions.get("rows")).toBe(before + 1);
    content.rows.sinks().custom("test:rows").remove("a");
    expect(engine.scene.revisions.get("rows")).toBe(before + 2);
  });

  it("routes rows by the custom sink's ID: only its own sink's, only from content placed in its world, and only when they change", async () => {
    const mine: RowsState = { material: -1, draws: [], syncs: 0 };
    const other: RowsState = { material: -1, draws: [], syncs: 0 };
    registerRenderFeature(engine, world, rowsFeature(mine));
    registerRenderFeature(engine, world, rowsFeature(other, "test:other"));
    const { content, item } = await placed("routed");
    // Content open but placed in another world, and content not placed.
    const elsewhere = engine.createWorld();
    const { content: away } = await placed("away", elsewhere);
    const loose = await engine.open(
      { url: "https://data.test/loose.sample" },
      { id: "loose" },
    );
    for (const c of [away, loose]) {
      c.rows.sinks().custom("test:rows").put(rows(4));
    }
    content.rows.sinks().custom("test:rows").put(rows(1));
    content.rows.sinks().custom("test:other").put(rows(2));
    engine.renderFrame();
    expect([mine.draws.length, other.draws.length]).toEqual([1, 2]);
    expect([mine.syncs, other.syncs]).toEqual([1, 1]);
    // Another feature's sink, and the points sink: not its rows.
    content.rows.sinks().custom("test:other").put(rows(3));
    content.rows.sinks().points.put({
      key: "p",
      crs: "EPSG:4978",
      count: 1,
      positions: new Float64Array(3),
    });
    engine.renderFrame();
    expect([mine.syncs, other.syncs]).toEqual([1, 2]);
    // Its item removed: the content's rows are no longer its world's.
    item.remove();
    engine.renderFrame();
    expect([mine.draws.length, other.draws.length]).toEqual([0, 0]);
  });
});

describe("a render feature that draws Gaussian splats answers picks by CS-832's rule", () => {
  const s = (
    splat: number,
    id: string,
    depth: number,
    opacity: number,
  ): SplatSample => ({ splat, id, depth, opacity });

  it("names the splat where the accumulated opacity, front to back, first reaches 0.5", () => {
    // Front to back: 0.3 (accumulated 0.3), then 0.3 (0.51): the second.
    const pick = splatPick([
      s(7, "far", 9, 0.9),
      s(1, "a", 1, 0.3),
      s(2, "b", 2, 0.3),
    ]);
    expect(pick?.id).toBe("b");
    expect(pick?.splat).toBe(2);
    expect(pick?.depth).toBe(2);
  });

  it("takes exactly 0.5 as reached", () => {
    expect(splatPick([s(1, "a", 1, 0.5), s(2, "b", 2, 1)])?.id).toBe("a");
  });

  it("has no answer where the opacity never reaches 0.5: a haze", () => {
    expect(
      splatPick([s(1, "a", 1, 0.2), s(2, "b", 2, 0.2), s(3, "c", 3, 0.1)]),
    ).toBeUndefined();
    expect(splatPick([])).toBeUndefined();
  });

  it("leaves out splats at or behind a surface: they count toward nothing", () => {
    const splats = [
      s(1, "front", 1, 0.3),
      s(2, "behind", 3, 0.9),
      s(3, "at", 2, 1),
    ];
    // Without the wall, the splat behind it would answer.
    expect(splatPick(splats)?.id).toBe("at");
    // A wall at 2 m: what's left never reaches 0.5.
    expect(splatPick(splats, { nearerThan: 2 })).toBeUndefined();
    const nearer = splatPick([...splats, s(4, "near", 1.5, 0.5)], {
      nearerThan: 2,
      top: 3,
    })!;
    expect(nearer.id).toBe("near");
    // Coverage and the top IDs count the seen splats alone.
    expect(nearer.top.map((t) => t.id)).toEqual(["near", "front"]);
    expect(nearer.coverage).toBeCloseTo(0.35 / 0.65, 12);
    expect(() => splatPick(splats, { nearerThan: 0 })).toThrow(/nearerThan/);
  });

  it("reports coverage: the share of the pixel's blend weight with the pick's ID", () => {
    // Weights: a 0.4, b 0.6 × 0.5 = 0.3, a 0.3 × 0.5 = 0.15 (total 0.85).
    const pick = splatPick([
      s(1, "a", 1, 0.4),
      s(2, "b", 2, 0.5),
      s(3, "a", 3, 0.5),
    ])!;
    expect(pick.id).toBe("b");
    expect(pick.coverage).toBeCloseTo(0.3 / 0.85, 12);
    // Every splat of the pick's ID counts, not the picked one alone:
    // weights a 0.3, a 0.7 × 0.3 = 0.21, b 0.49 (total 1).
    const both = splatPick([
      s(1, "a", 1, 0.3),
      s(2, "a", 2, 0.3),
      s(3, "b", 3, 1),
    ])!;
    expect([both.id, both.splat]).toEqual(["a", 2]);
    expect(both.coverage).toBeCloseTo(0.51, 12);
  });

  it("gives the top k IDs by blend weight, each with its heaviest splat", () => {
    const pick = splatPick(
      [
        s(1, "a", 1, 0.4),
        s(2, "b", 2, 0.5),
        s(3, "a", 3, 0.5),
        s(4, "c", 4, 0.1),
      ],
      { top: 2 },
    )!;
    const total = 0.4 + 0.3 + 0.15 + 0.015;
    expect(pick.top.map((t) => t.id)).toEqual(["a", "b"]);
    expect(pick.top[0]!.weight).toBeCloseTo(0.55 / total, 12);
    expect(pick.top[0]!.splat).toBe(1);
    expect(pick.top[1]!.weight).toBeCloseTo(0.3 / total, 12);
    expect(splatPick([s(1, "a", 1, 1)])!.top).toEqual([]);
  });

  it("is the same whatever order the splats come in: depth ties broken by ID, then by splat index", () => {
    const splats = [
      s(5, "late", 1, 0.5),
      s(3, "early", 1, 0.5),
      s(9, "back", 4, 1),
    ];
    expect(splatPick(splats)?.id).toBe("early");
    expect(splatPick([...splats].reverse())?.id).toBe("early");
    // Two sets at one pixel: one depth, one splat index, two IDs.
    const sets = [s(0, "set-b", 1, 0.5), s(0, "set-a", 1, 0.5)];
    expect(splatPick(sets)?.id).toBe("set-a");
    expect(splatPick([...sets].reverse())?.id).toBe("set-a");
  });

  it("refuses samples it can't read", () => {
    expect(() => splatPick([s(1, "a", 1, 1.5)])).toThrow(/opacity from 0 to 1/);
    expect(() => splatPick([s(1, "a", Number.NaN, 1)])).toThrow(/finite depth/);
    expect(() => splatPick([], { top: -1 })).toThrow(/`top` is a whole number/);
  });

  describe("through the engine", () => {
    let engine: Engine;
    let world: World;
    let view: View;
    beforeEach(async () => {
      ({ engine, world, view } = await scene());
    });
    afterEach(() => engine.destroy());

    it("picks a registered splat feature at a pixel by the rule, nearest feature first, hidden splats left out", () => {
      const asked: unknown[] = [];
      registerRenderFeature(
        engine,
        world,
        splatFeature((pixel) => {
          asked.push(pixel);
          return [s(1, "near", 3, 0.6), s(2, "behind", 4, 1)];
        }, "test:near"),
      );
      registerRenderFeature(
        engine,
        world,
        splatFeature(
          () => [s(1, "far", 1, 0.2), s(2, "far", 2, 0.4), s(3, "x", 9, 1)],
          "test:far",
        ),
      );
      registerRenderFeature(
        engine,
        world,
        splatFeature(() => [s(1, "haze", 1, 0.1)], "test:haze"),
      );
      engine.renderFrame();
      const picks = pickRenderFeatures(engine, view, 10, 20, { top: 1 });
      expect(picks.map((p) => [p.feature, p.id, p.depth])).toEqual([
        ["test:far", "far", 2],
        ["test:near", "near", 3],
      ]);
      expect(picks[1]!.coverage).toBeCloseTo(0.6, 12);
      expect(picks[1]!.top.map((t) => t.id)).toEqual(["near"]);
      expect(asked[0]).toEqual({
        x: 10,
        y: 20,
        view: { width: 64, height: 48, viewBit: engine.viewBit(view) },
      });
      expect(Object.isFrozen(asked[0])).toBe(true);
      // A wall at 2.5 m hides the near feature's splats.
      expect(
        pickRenderFeatures(engine, view, 10, 20, { nearerThan: 2.5 }).map(
          (p) => p.feature,
        ),
      ).toEqual(["test:far"]);
    });

    it("reports a feature whose samples throw, and answers for the rest", () => {
      registerRenderFeature(
        engine,
        world,
        splatFeature(() => {
          throw new Error("no samples");
        }, "test:broken"),
      );
      registerRenderFeature(
        engine,
        world,
        splatFeature(() => [s(1, "fine", 1, 1)], "test:fine"),
      );
      engine.renderFrame();
      expect(
        pickRenderFeatures(engine, view, 1, 1).map((p) => p.feature),
      ).toEqual(["test:fine"]);
      expect(
        engine.errors
          .filter((e) => e.kind === "resource")
          .map((e) => e.message),
      ).toEqual([
        expect.stringMatching(
          /"test:broken": its splat samples were refused: no samples/,
        ),
      ]);
      // The caller's own options still throw to the caller.
      expect(() =>
        pickRenderFeatures(engine, view, 1, 1, { top: 0.5 }),
      ).toThrow(/`top` is a whole number/);
    });

    it("asks no feature over another world, and answers nothing in a view not yet drawn", () => {
      registerRenderFeature(
        engine,
        engine.createWorld(),
        splatFeature(() => [s(1, "elsewhere", 1, 1)]),
      );
      expect(pickRenderFeatures(engine, view, 1, 1)).toEqual([]);
      engine.renderFrame();
      expect(pickRenderFeatures(engine, view, 1, 1)).toEqual([]);
    });
  });
});
