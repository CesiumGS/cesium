// The pick window's switch (CS-1919, scene/pickWindow.ts;
// docs/design/pick-query-service.md, step 4a) on the fake GPU of
// test/fakeGpu.ts. With it on, the invariant holds: no pick encodes the old
// "pick" compute pass or binds the view's ID target, whichever kind it is,
// in a drawn view's tick or in the pick-only tick of an idle view, and
// none asks the CPU's stand-in for translucent terrain (the window draws
// that ground itself). No pipeline writes the ID target, the opaque pass
// stores nothing in it, and a post stage that reads IDs is refused, naming
// the switch, and a graph stage's pass that reads them is reported. A
// billboard's reach on screen, which widens the window's cull, grows on
// every path that grows the billboard. With it off, nothing changes: the
// same checks find the old pass, the target's writes and its store, and no
// pipeline of the window's own is made, clipped or not.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Globe } from "../packages/core/src/globe/Globe.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import * as mat4 from "../packages/core/src/math/mat4.ts";
import {
  createBillboard,
  createBox,
} from "../packages/core/src/scene/meshes.ts";
import { pickWindowSwitch } from "../packages/core/src/scene/pickWindow.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import { createPostStage } from "../packages/core/src/scene/postStage.ts";
import type { GraphStage } from "../packages/core/src/render/post/chain.ts";
import { StrokeSet } from "../packages/core/src/vector/StrokeSet.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  contentThroughLoadGltf,
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

const R = 6_378_137;

/** What the fake device was asked to do, for the invariant's checks. */
interface Recorded {
  /** Every render pipeline's descriptor, in the order asked. */
  readonly pipelines: GPURenderPipelineDescriptor[];
  /** The labels of compute passes begun since `clear`. */
  readonly computePasses: string[];
  /** Render passes begun since `clear`, by label. */
  readonly renderPasses: GPURenderPassDescriptor[];
  /** Bind groups made since `clear`, by what they bind. */
  readonly groups: GPUBindGroupDescriptor[];
  clear(): void;
}

let engine: Engine;
let world: World;
let view: View;
let recorded: Recorded;

afterEach(() => {
  pickWindowSwitch.on = false;
  vi.restoreAllMocks();
});

/**
 * An engine on a fake device that records its pipelines, passes and bind
 * groups, made with the switch `on`, with a box under a view's center,
 * drawn once.
 */
async function setUp(on: boolean): Promise<void> {
  installGpuGlobals();
  const device = fakeDevice({});
  const pipelines: GPURenderPipelineDescriptor[] = [];
  const computePasses: string[] = [];
  const renderPasses: GPURenderPassDescriptor[] = [];
  const groups: GPUBindGroupDescriptor[] = [];
  const createAsync = device.createRenderPipelineAsync.bind(device);
  device.createRenderPipelineAsync = (d) => {
    pipelines.push(d);
    return createAsync(d);
  };
  const createSync = device.createRenderPipeline.bind(device);
  device.createRenderPipeline = (d) => {
    pipelines.push(d);
    return createSync(d);
  };
  const createGroup = device.createBindGroup.bind(device);
  device.createBindGroup = (d) => {
    groups.push(d);
    return createGroup(d);
  };
  const createEncoder = device.createCommandEncoder.bind(device);
  device.createCommandEncoder = (d) => {
    const encoder = createEncoder(d);
    const compute = encoder.beginComputePass.bind(encoder);
    const render = encoder.beginRenderPass.bind(encoder);
    encoder.beginComputePass = (p) => {
      computePasses.push(p?.label ?? "");
      return compute(p);
    };
    encoder.beginRenderPass = (p) => {
      renderPasses.push(p);
      return render(p);
    };
    return encoder;
  };
  installFakeNavigator(device);
  pickWindowSwitch.on = on;
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  engine = contentThroughLoadGltf(await Engine.create({ limits: "adapter" }));
  engine.ctx.pipelines.startLater();
  await engine.ctx.pipelines.laterSettled();
  recorded = {
    pipelines,
    computePasses,
    renderPasses,
    groups,
    clear() {
      computePasses.length = 0;
      renderPasses.length = 0;
      groups.length = 0;
    },
  };
  world = engine.createWorld({ maxDraws: 16 });
  world.addDraw({
    mesh: world.addMesh(createBox()),
    origin: Float64Array.of(R, 0, 0),
    parent: world.bodyAnchor(EARTH),
    name: "box",
  });
  view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  view.camera.position.set([R + 1000, 0, 0]);
  view.camera.direction.set([-1, 0, 0]);
  view.camera.orient(Float64Array.of(0, 0, 1));
  view.camera.version++;
  engine.renderFrame();
}

/** A stand-in Globe in the view's world that answers the CPU's terrain ray. */
function addGlobe() {
  const stoppingTerrainHit = vi.fn(() => undefined);
  const globe = Object.defineProperties(Object.create(Globe.prototype), {
    world: { value: world },
    show: { value: true },
    anchor: { value: world.bodyAnchor(EARTH) },
    update: { value: () => {} },
    transitioning: { value: false },
    // No regions: the window's masks are 0, as for opaque ground.
    clips: { value: { partial: [] } },
    stoppingTerrainHit: { value: stoppingTerrainHit },
  }) as Globe;
  (engine.tilesets as unknown[]).push(globe);
  return stoppingTerrainHit;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

/** The view's ID target's view, as its frame holds it. */
const idsView = () => engine.raster.viewFrames.get(view)!.idsView;

/** Whether a bind group made since the last `clear` binds the view's ID target. */
const bindsIds = () =>
  recorded.groups.some((g) =>
    [...g.entries].some((e) => e.resource === idsView()),
  );

/** One pick of each kind, settled. */
async function pickEach(tick: () => void): Promise<void> {
  const picks = [
    view.pickSlot!.request("pick", 32, 24),
    view.pickSlot!.request("position", 31, 24),
    view.pickSlot!.request("point", 30, 24),
  ];
  tick();
  await flush();
  const outcomes = await Promise.all(picks);
  // Each settled, and none failed.
  expect(outcomes.map((o) => o.reason === "failed")).toEqual([
    false,
    false,
    false,
  ]);
}

describe("the pick window's switch, on", () => {
  it("encodes no pick pass and binds no ID target, for each kind of pick in a drawn view's tick", async () => {
    await setUp(true);
    const stoppingTerrainHit = addGlobe();
    recorded.clear();
    await pickEach(() => engine.renderFrame());
    expect(recorded.computePasses).not.toContain("pick");
    expect(bindsIds()).toBe(false);
    // The window drew each, and the CPU's terrain stand-in wasn't asked.
    expect(
      recorded.renderPasses.filter((p) => p.label === "pick.domain"),
    ).toHaveLength(3);
    expect(stoppingTerrainHit).not.toHaveBeenCalled();
  });

  it("encodes no pick pass and binds no ID target in an idle view's pick-only tick", async () => {
    await setUp(true);
    // (A stand-in globe doesn't survive the loop's own ticks: the stand-in's
    // check is the drawn tick's, above, through the same encode.)
    const internals = engine as unknown as { tick(): void };
    for (let i = 0; i < 4; i++) {
      internals.tick();
    }
    const rendered = engine.stats.framesRendered;
    recorded.clear();
    await pickEach(() => internals.tick());
    expect(engine.stats.framesRendered).toBe(rendered);
    expect(recorded.computePasses).not.toContain("pick");
    expect(bindsIds()).toBe(false);
    expect(
      recorded.renderPasses.filter((p) => p.label === "pick.domain"),
    ).toHaveLength(3);
  });

  it("writes and stores nothing in the ID target", async () => {
    await setUp(true);
    // A stroke set and a custom shader make their own pipelines: theirs are
    // checked with the engine's.
    const strokes = new StrokeSet(engine, world, {
      capacity: 16,
      origin: Float64Array.of(R, 0, 0),
    });
    expect(world.hasDraw(strokes.draw)).toBe(true);
    const shader = new CustomShader({
      label: "tint",
      fragment:
        "fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}",
    });
    await engine.ctx.shaders.compile(shader);
    const writers = recorded.pipelines.filter((d) =>
      (d.fragment?.targets ?? []).some((t) => t?.format === "rg16uint"),
    );
    const labels = writers.map((d) => d.label ?? "");
    // The opaque pipelines, splats and strokes among them, and the custom
    // shader's.
    expect(labels).toEqual(
      expect.arrayContaining([
        "opaque",
        "splats",
        "strokes.opaque",
        expect.stringMatching(/^tint /),
      ]),
    );
    const masks = writers.map(
      (d) =>
        d.fragment!.targets!.find((t) => t?.format === "rg16uint")!.writeMask ??
        GPUColorWrite.ALL,
    );
    expect(masks.filter((mask) => mask !== 0)).toEqual([]);
    recorded.clear();
    engine.renderFrame();
    const opaque = recorded.renderPasses.find((p) => p.label === "opaque");
    expect([...opaque!.colorAttachments][1]!.storeOp).toBe("discard");
  });

  it("makes the window's pipelines for lines, points, strokes and splats, and blended parts", async () => {
    await setUp(true);
    const labels = recorded.pipelines.map((d) => d.label ?? "");
    expect(labels).toEqual(
      expect.arrayContaining(["pick.lines", "pick.points", "splats.pick"]),
    );
    const pick = recorded.pipelines.find((d) => d.label === "pick")!;
    expect(pick.fragment!.constants).toEqual({ 2: 1 });
  });

  it("tracks how far a billboard reaches on screen, for the window's cull", async () => {
    await setUp(true);
    expect(world.draws.billboardReach).toBe(0);
    const mesh = world.addMesh(createBillboard());
    world.addDraw({
      mesh,
      origin: Float64Array.of(R, 0, 0),
      billboard: { size: 16 },
    });
    // The quad's corners, ±0.5 model units, are pixels times its size.
    const extent = Math.hypot(mesh.center[0], mesh.center[1]) + mesh.radius;
    expect(world.draws.billboardReach).toBeCloseTo(extent * 16);
    expect(world.draws.billboardReach).toBeGreaterThanOrEqual(8 * Math.SQRT2);
    // Instances scale it by the largest; it never shrinks.
    const scaled = mat4.fromScale(mat4.mat4(), 3, 3, 1);
    world.addDraw({
      mesh,
      origin: Float64Array.of(R, 0, 0),
      billboard: { size: 16 },
      instances: { matrices: [...mat4.mat4(), ...scaled] },
    });
    expect(world.draws.billboardReach).toBeCloseTo(extent * 16 * 3);
  });

  /** A billboard of size 16, placed by `options`, and its reach unscaled. */
  function addBillboard(
    options: Omit<Parameters<World["addDraw"]>[0], "mesh" | "billboard">,
  ) {
    const mesh = world.addMesh(createBillboard());
    const handle = world.addDraw({ mesh, billboard: { size: 16 }, ...options });
    const extent = Math.hypot(mesh.center[0], mesh.center[1]) + mesh.radius;
    return { handle, extent, reach: extent * 16 };
  }

  /** A transform at the view's box that scales by `s`. */
  const scaledAt = (s: number) => {
    const m = mat4.fromScale(mat4.mat4(), s, s, s);
    m[12] = R;
    return m;
  };

  it("grows a billboard's reach when its shared transform scales it up", async () => {
    await setUp(true);
    const transform = world.addTransform(scaledAt(1), world.bodyAnchor(EARTH));
    const { reach } = addBillboard({ transform });
    expect(world.draws.billboardReach).toBeCloseTo(reach);
    world.setTransform(transform, scaledAt(4));
    engine.renderFrame();
    expect(world.draws.billboardReach).toBeCloseTo(reach * 4);
    // Scaling down never shrinks it.
    world.setTransform(transform, scaledAt(0.5));
    engine.renderFrame();
    expect(world.draws.billboardReach).toBeCloseTo(reach * 4);
  });

  it("grows a billboard's reach when a parent of its transform scales it up", async () => {
    await setUp(true);
    const parent = world.addTransform(scaledAt(1), world.bodyAnchor(EARTH));
    const { reach } = addBillboard({ origin: new Float64Array(3), parent });
    expect(world.draws.billboardReach).toBeCloseTo(reach);
    world.setTransform(parent, scaledAt(5));
    engine.renderFrame();
    expect(world.draws.billboardReach).toBeCloseTo(reach * 5);
  });

  it("grows a billboard's reach when an instance's matrix scales it up", async () => {
    await setUp(true);
    const { handle, reach } = addBillboard({
      origin: Float64Array.of(R, 0, 0),
      parent: world.bodyAnchor(EARTH),
      instances: { matrices: [...mat4.mat4(), ...mat4.mat4()] },
    });
    expect(world.draws.billboardReach).toBeCloseTo(reach);
    world.setInstance(handle, 1, {
      matrix: mat4.fromScale(mat4.mat4(), 6, 6, 1),
    });
    expect(world.draws.billboardReach).toBeCloseTo(reach * 6);
  });

  it("grows a billboard's reach when a custom shader displaces it farther", async () => {
    await setUp(true);
    const { handle, extent, reach } = addBillboard({
      origin: Float64Array.of(R, 0, 0),
      parent: world.bodyAnchor(EARTH),
    });
    expect(world.draws.billboardReach).toBeCloseTo(reach);
    world.setDrawShader(
      handle,
      new CustomShader({
        label: "swell",
        fragment:
          "fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}",
        displacement: 2,
      }),
    );
    // The displacement is in model units: its corners' pixels times the size.
    expect(world.draws.billboardReach).toBeCloseTo((extent + 2) * 16);
  });

  it("reports a graph stage's pass that reads the view's IDs, naming the switch", async () => {
    await setUp(true);
    const stage: GraphStage = {
      name: "idTint",
      slot: "scene",
      kind: "look",
      label: "ID tint",
      enabled: false,
      register(graph, io) {
        graph.addPass("idTint.read", { reads: [io.ids] }, () => {});
        graph.addPass("idTint.other", { reads: [io.depth] }, () => {});
      },
    };
    view.observer.stages = [stage];
    engine.renderFrame();
    const reported = engine.errors.filter((e) =>
      e.message.includes("pickWindowSwitch"),
    );
    expect(reported.map((e) => e.message)).toEqual([
      'Graph stage "idTint": its pass "idTint.read" reads the view\'s IDs (`ChainIo.ids`), which the pick window\'s switch (pickWindowSwitch) leaves unwritten, so it reads zeros.',
    ]);
  });

  it("refuses a post stage that reads IDs, naming the switch, and draws on", async () => {
    await setUp(true);
    view.observer.stages = [
      createPostStage({
        name: "outline",
        slot: "scene",
        kind: "look",
        label: "Outline (a look)",
        reads: ["ids"],
        shader: `fn postStage(input: PostInput) -> vec4<f32> {
          return vec4<f32>(f32(postIdAt(input.pixel)));
        }`,
      }),
    ];
    engine.renderFrame();
    const refused = engine.errors.filter((e) =>
      e.message.includes("pickWindowSwitch"),
    );
    expect(refused.map((e) => e.message)).toEqual([
      'Post stage "outline": it reads the view\'s IDs ("ids"), which the pick window\'s switch (pickWindowSwitch) leaves unwritten, and is left out.',
    ]);
  });
});

describe("the pick window's switch, off (the default)", () => {
  it("leaves the pick pass, the ID target's writes and its store as they were", async () => {
    expect(pickWindowSwitch.on).toBe(false);
    await setUp(false);
    expect(engine.ctx.pickWindow).toBe(false);
    const stoppingTerrainHit = addGlobe();
    recorded.clear();
    await pickEach(() => engine.renderFrame());
    expect(recorded.computePasses).toContain("pick");
    expect(bindsIds()).toBe(true);
    expect(stoppingTerrainHit).toHaveBeenCalled();
    const opaque = recorded.renderPasses.find((p) => p.label === "opaque");
    expect([...opaque!.colorAttachments][1]!.storeOp).toBe("store");
    // A stroke set's pipelines are made with the rest.
    const strokes = new StrokeSet(engine, world, {
      capacity: 16,
      origin: Float64Array.of(R, 0, 0),
    });
    expect(world.hasDraw(strokes.draw)).toBe(true);
    // Every pipeline that writes the ID target writes it: only the sky's
    // and the depth prepass's mask it, as they always have.
    const idTarget = (d: GPURenderPipelineDescriptor) =>
      (d.fragment?.targets ?? []).find((t) => t?.format === "rg16uint");
    const withTarget = recorded.pipelines.filter((d) => idTarget(d));
    const masked = withTarget
      .filter((d) => idTarget(d)!.writeMask === 0)
      .map((d) => d.label ?? "");
    expect(masked.filter((label) => !/^(sky\.|depth\b)/.test(label))).toEqual(
      [],
    );
    const writers = withTarget
      .filter((d) => idTarget(d)!.writeMask !== 0)
      .map((d) => d.label ?? "");
    expect(writers).toEqual(
      expect.arrayContaining(["opaque", "splats", "strokes.opaque"]),
    );
    // None of the window's own is made.
    const labels = recorded.pipelines.map((d) => d.label ?? "");
    for (const label of [
      "pick.lines",
      "pick.points",
      "splats.pick",
      "strokes.pick",
    ]) {
      expect(labels).not.toContain(label);
    }
    const pick = recorded.pipelines.find((d) => d.label === "pick")!;
    expect(pick.fragment!.constants).toBeUndefined();
  });

  it("makes no clipped pipeline of the window's own when the clipped ones are warmed", async () => {
    await setUp(false);
    await engine.ctx.pipelines.warmClipped();
    const clipped = recorded.pipelines
      .map((d) => d.label ?? "")
      .filter((label) => label.endsWith(" (clipped)"));
    expect(clipped).toContain("opaque (clipped)");
    expect(clipped).not.toContain("pick.lines (clipped)");
    expect(clipped).not.toContain("pick.points (clipped)");
  });
});

describe("the pick window's switch, on, warming the clipped pipelines", () => {
  it("makes the window's own clipped pipelines too", async () => {
    await setUp(true);
    await engine.ctx.pipelines.warmClipped();
    const labels = recorded.pipelines.map((d) => d.label ?? "");
    expect(labels).toEqual(
      expect.arrayContaining(["pick.lines (clipped)", "pick.points (clipped)"]),
    );
  });
});
