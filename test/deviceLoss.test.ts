// Recovery from a lost GPU device (CS-1645; docs/design/wgsl-input.md,
// section 4.5): the render context, the sky and the engine-wide state are
// made again on the replacement device; the post stages that were on, and
// the custom shaders drawn with the loop check lifted, stay off there until
// the host turns them on (`enabled`), and `Engine.suspended` says why. A
// world made on the lost device isn't drawn. On fake devices (test/fakeGpu.ts):
// no real device is lost. CS-602's device-loss tests start here.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sky } from "../packages/core/src/atmosphere/Sky.ts";
import type { StarField } from "../packages/core/src/atmosphere/stars.ts";
import { UNITLESS_SKY } from "../packages/core/src/gpu/Environment.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import type { WebGpuDevice } from "../packages/core/src/render/webgpuDevice.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";
import type {
  Engine,
  SuspendedStage,
} from "../packages/core/src/scene/Engine.ts";
import { FeatureStyle } from "../packages/core/src/scene/FeatureStyle.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { createPostStage } from "../packages/core/src/scene/postStage.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { PickWindowRequest } from "../packages/core/src/scene/query/picks/pickService.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

const R = 6_378_137;

const PASS_THROUGH = `fn postStage(input: PostInput) -> vec4<f32> {
  return postColorAt(input.pixel);
}`;

/** A fake device whose `lost` resolves on `lose`. */
function losableDevice(): { device: GPUDevice; lose: (m?: string) => void } {
  const device = fakeDevice({});
  let lose!: (message?: string) => void;
  (device as unknown as { lost: Promise<GPUDeviceLostInfo> }).lost =
    new Promise((resolve) => {
      lose = (message = "a test") =>
        resolve({ reason: "unknown", message } as GPUDeviceLostInfo);
    });
  return { device, lose };
}

/** An engine on a device that can be lost, every startup pipeline made. */
async function engineOnLosable(): Promise<{
  engine: Engine;
  lose: (message?: string) => void;
}> {
  installGpuGlobals();
  const { device, lose } = losableDevice();
  installFakeNavigator(device);
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create({ limits: "adapter" });
  engine.stop();
  engine.ctx.pipelines.startLater();
  await engine.ctx.pipelines.laterSettled();
  made.push(engine);
  return { engine, lose };
}

/**
 * Loses the device with the browser handing out `replacement`, then waits
 * for the render context to be made again on it.
 */
async function loseAndRebuild(
  engine: Engine,
  lose: (message?: string) => void,
  replacement: GPUDevice = fakeDevice({}),
  message?: string,
): Promise<GPUDevice> {
  installFakeNavigator(replacement);
  const restored = new Promise((resolve) =>
    engine.gpu.events.on("restored", resolve),
  );
  lose(message);
  await restored;
  await (engine.device as WebGpuDevice).rebuilding;
  return replacement;
}

/**
 * Holds the next adapter request until `release`: what the loss handler
 * does while the replacement is asked for.
 */
function holdAdapter(): () => void {
  const gpu = navigator.gpu as unknown as {
    requestAdapter: (o?: GPURequestAdapterOptions) => Promise<unknown>;
  };
  const ask = gpu.requestAdapter.bind(gpu);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  gpu.requestAdapter = async (o) => {
    await held;
    return ask(o);
  };
  return release;
}

/** Every pending microtask, and those they queue, runs before this settles. */
const drained = () => new Promise((resolve) => setTimeout(resolve, 0));

function addView(engine: Engine, world: World = engine.createWorld()): View {
  const view = engine.addView({ target: new OffscreenTarget(64, 36), world });
  view.camera.lookAt(v3.vec3(R + 100, 0, 0), 0, -Math.PI / 2, 100);
  return view;
}

const deviceReports = (engine: Engine) =>
  engine.errors.filter((e) => e.kind === "device").map((e) => e.message);

let made: Engine[] = [];
afterEach(() => {
  for (const engine of made) {
    engine.destroy();
  }
  made = [];
  vi.restoreAllMocks();
});

const quiet = () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
};

describe("the render context after a lost device", () => {
  it("is made again on the replacement device, with the engine's errors", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const before = { ctx: engine.ctx, raster: engine.raster };
    const sky = engine.raster.sky;
    const errors = engine.ctx.errors;
    const replacement = await loseAndRebuild(engine, lose);
    expect(engine.gpu.device).toBe(replacement);
    expect(engine.ctx).not.toBe(before.ctx);
    expect(engine.ctx.device).toBe(replacement);
    expect(engine.raster).not.toBe(before.raster);
    expect(engine.raster.sky).not.toBe(sky);
    // The engine's errors stay one list: the loss is in it.
    expect(engine.ctx.errors).toBe(errors);
    expect(deviceReports(engine)[0]).toContain("a test");
    // The later round of the new context starts at once and settles.
    await expect(engine.pipelinesReady).resolves.toBeUndefined();
  });

  it("draws a world made since on the replacement device, and not one made on the lost device", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const old = engine.createWorld();
    old.addDraw({
      mesh: old.addMesh(createBox()),
      origin: v3.vec3(),
      model: m4.mat4(),
    });
    const view = addView(engine, old);
    engine.renderFrame();
    expect(engine.raster.viewFrames.has(view)).toBe(true);
    const replacement = await loseAndRebuild(engine, lose);
    expect(
      deviceReports(engine).some((m) =>
        m.includes(`World ${old.id}'s content was on the lost GPU device`),
      ),
    ).toBe(true);
    let encoded = 0;
    const encoder = replacement.createCommandEncoder.bind(replacement);
    replacement.createCommandEncoder = (d) => {
      encoded++;
      return encoder(d);
    };
    engine.renderFrame();
    // The view of the lost device's world isn't drawn.
    expect(engine.raster.viewFrames.has(view)).toBe(false);
    // Given a world made since, it draws on the replacement device.
    const world = engine.createWorld();
    expect(world.ctx).toBe(engine.ctx);
    world.addDraw({
      mesh: world.addMesh(createBox()),
      origin: v3.vec3(),
      model: m4.mat4(),
    });
    view.world = world;
    encoded = 0;
    engine.renderFrame();
    expect(engine.raster.viewFrames.has(view)).toBe(true);
    expect(encoded).toBeGreaterThan(0);
  });

  it("draws a view without a world on the replacement device: its empty world is made again (CS-1511)", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const world = engine.createWorld();
    const view = addView(engine, world);
    // Its world ends, so it draws the engine's empty world (CS-1405).
    engine.removeWorld(world);
    expect(view.world).toBeUndefined();
    engine.renderFrame();
    const lostEmpty = engine.emptyWorld();
    expect(engine.raster.viewFrames.has(view)).toBe(true);
    await loseAndRebuild(engine, lose);
    engine.renderFrame();
    // The empty world on the lost device is let go, and one on the
    // replacement is drawn: no report names it, since it held nothing.
    expect(lostEmpty.destroyed).toBe(true);
    expect(engine.emptyWorld().ctx).toBe(engine.ctx);
    expect(engine.raster.viewFrames.has(view)).toBe(true);
    expect(deviceReports(engine).some((m) => m.includes("World "))).toBe(false);
  });

  it("keeps the haze the host set", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    engine.visibility = 20;
    engine.aerosol = "maritime";
    await loseAndRebuild(engine, lose);
    expect(engine.visibility).toBe(20);
    expect(engine.aerosol).toBe("maritime");
  });

  it("keeps the image-based lighting sky the host set", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const before = engine.environment;
    engine.environment.setSky(UNITLESS_SKY);
    await loseAndRebuild(engine, lose);
    // A new environment, on the replacement: the old one is stale.
    expect(engine.environment).not.toBe(before);
    expect(engine.environment.lastSky).toBe(UNITLESS_SKY);
  });

  it("sets the stars again on the replacement device's sky", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const set = vi
      .spyOn(Sky.prototype, "setStarField")
      .mockImplementation(() => {});
    // As a star map or a sky pack leaves it once loaded.
    const field = { stars: 0 } as unknown as StarField;
    (engine as unknown as { starField: StarField }).starField = field;
    await loseAndRebuild(engine, lose);
    expect(set).toHaveBeenCalledWith(field);
    expect(set.mock.contexts.at(-1)).toBe(engine.raster.sky);
  });

  it("says the Moon's map must be set again", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    vi.spyOn(Sky.prototype, "setMoonMap").mockImplementation(() => {});
    engine.setMoonMap({} as ImageBitmap, 0.12);
    await loseAndRebuild(engine, lose);
    expect(
      deviceReports(engine).some((m) =>
        m.includes("The Moon's map was on the lost GPU device"),
      ),
    ).toBe(true);
  });

  it("refuses picks in a view of a world made on the lost device", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const view = addView(engine);
    await loseAndRebuild(engine, lose);
    const [readback] = (engine.device as WebGpuDevice).encodePicks(view, [
      {} as PickWindowRequest,
    ]);
    await expect(readback!.mapped).rejects.toThrow(
      "the view's world was made on a lost GPU device",
    );
  });

  it("fails HDR reads in a view of a world made on the lost device, which no render answers", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const view = addView(engine);
    await loseAndRebuild(engine, lose);
    const read = view.readHdr();
    const glare = view.readHdr({ after: "glare" });
    engine.renderFrame();
    // Each settles (CS-1469), naming the loss; none is left to wake the loop.
    await expect(read).rejects.toThrow(
      "the view's world was made on a lost GPU device",
    );
    await expect(glare).rejects.toThrow(
      "the view's world was made on a lost GPU device",
    );
    expect(view.pendingHdrReads).toHaveLength(0);
    expect(view.pendingGlareReads).toHaveLength(0);
  });

  it("reports a rebuild that fails, and keeps the old context", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const before = engine.ctx;
    const replacement = fakeDevice({});
    replacement.createComputePipelineAsync = () =>
      Promise.reject(new Error("no pipelines here"));
    await loseAndRebuild(engine, lose, replacement);
    expect(engine.ctx).toBe(before);
    expect(
      deviceReports(engine).some(
        (m) =>
          m.includes(
            "The render context couldn't be made again on the replacement GPU device",
          ) && m.includes("no pipelines here"),
      ),
    ).toBe(true);
  });

  it("is dropped, unreported, when the replacement is lost too, which isn't replaced", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const before = engine.ctx;
    const second = losableDevice();
    installFakeNavigator(second.device);
    const restored = new Promise((resolve) =>
      engine.gpu.events.on("restored", resolve),
    );
    lose();
    await restored;
    // Lost while its context is being made.
    second.lose("again");
    await (engine.device as WebGpuDevice).rebuilding;
    await drained();
    expect(engine.ctx).toBe(before);
    const reports = deviceReports(engine);
    expect(reports.some((m) => m.includes("couldn't be made again"))).toBe(
      false,
    );
    // Lost twice within the window: no third device is asked for.
    expect(
      reports.some((m) =>
        m.includes("The GPU device was lost again within 60 seconds"),
      ),
    ).toBe(true);
    expect(engine.gpu.device).toBe(second.device);
  });

  it("replaces a device lost again once the window has passed", async () => {
    quiet();
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { engine, lose } = await engineOnLosable();
    const second = losableDevice();
    await loseAndRebuild(engine, lose, second.device);
    now += 61_000;
    const third = await loseAndRebuild(engine, second.lose);
    expect(engine.ctx.device).toBe(third);
  });

  it("reports a replacement that can't be asked for", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    (
      navigator.gpu as unknown as { requestAdapter: () => Promise<null> }
    ).requestAdapter = () => Promise.resolve(null);
    lose();
    await drained();
    expect(
      deviceReports(engine).some((m) =>
        m.includes(
          "A replacement GPU device couldn't be made: No WebGPU adapter is available.",
        ),
      ),
    ).toBe(true);
  });

  it("frees the replacement if the engine is destroyed while it is asked for", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const replacement = fakeDevice({});
    const destroy = vi.fn();
    replacement.destroy = destroy;
    installFakeNavigator(replacement);
    const release = holdAdapter();
    const lost = new Promise((resolve) =>
      engine.gpu.events.on("lost", resolve),
    );
    lose();
    await lost;
    made = made.filter((e) => e !== engine);
    engine.destroy();
    release();
    await drained();
    expect(destroy).toHaveBeenCalled();
    expect((engine.device as WebGpuDevice).rebuilding).toBeUndefined();
  });

  it("is dropped if the engine is destroyed before it is made", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const before = engine.ctx;
    installFakeNavigator(fakeDevice({}));
    const restored = new Promise((resolve) =>
      engine.gpu.events.on("restored", resolve),
    );
    lose();
    await restored;
    made = made.filter((e) => e !== engine);
    engine.destroy();
    await (engine.device as WebGpuDevice).rebuilding;
    expect(engine.ctx).toBe(before);
  });
});

describe("Engine.onContextRestored", () => {
  it("is called once after a loss and rebuild, with the suspended stages as its detail", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const stage = createPostStage({
      name: "plain",
      slot: "display",
      kind: "look",
      label: "Plain (a look)",
      shader: PASS_THROUGH,
    });
    addView(engine).observer.stages = [stage];
    engine.renderFrame();
    const heard: Array<readonly SuspendedStage[]> = [];
    engine.onContextRestored((suspended) => heard.push(suspended));
    expect(heard).toHaveLength(0);
    await loseAndRebuild(engine, lose);
    await drained();
    expect(heard).toHaveLength(1);
    expect(heard[0]!.map((s) => s.name)).toEqual(["plain"]);
    expect(heard[0]).toEqual(engine.suspended);
  });

  it("is called with the replacement's context in use, so a listener can make a world there", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const made: World[] = [];
    let ctxInUse: unknown;
    engine.onContextRestored(() => {
      ctxInUse = engine.ctx;
      made.push(engine.createWorld());
    });
    const before = engine.ctx;
    const replacement = await loseAndRebuild(engine, lose);
    expect(made).toHaveLength(1);
    expect(ctxInUse).not.toBe(before);
    expect((ctxInUse as { device: GPUDevice }).device).toBe(replacement);
    expect(made[0]!.ctx).toBe(engine.ctx);
  });

  it("stops being called once unsubscribed, and a listener that throws is reported", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const gone = vi.fn();
    engine.onContextRestored(gone)();
    engine.onContextRestored(() => {
      throw new Error("a host bug");
    });
    await loseAndRebuild(engine, lose);
    expect(gone).not.toHaveBeenCalled();
    expect(deviceReports(engine).some((m) => m.includes("a host bug"))).toBe(
      true,
    );
  });

  it("isn't called when the replacement is lost within 60 seconds, nor at first start", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const heard = vi.fn();
    engine.onContextRestored(heard);
    await drained();
    expect(heard).not.toHaveBeenCalled();
    const second = losableDevice();
    installFakeNavigator(second.device);
    const restored = new Promise((resolve) =>
      engine.gpu.events.on("restored", resolve),
    );
    lose();
    await restored;
    second.lose("again");
    await (engine.device as WebGpuDevice).rebuilding;
    await drained();
    expect(heard).not.toHaveBeenCalled();
    expect(
      deviceReports(engine).some((m) =>
        m.includes("The GPU device was lost again within 60 seconds"),
      ),
    ).toBe(true);
  });
});

describe("stages a lost device suspends", () => {
  it("turns off the post stages that were on and keeps them off on the replacement, naming those with unbounded loops", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const lifted = createPostStage({
      name: "marching",
      slot: "scene",
      kind: "look",
      label: "Marching (a look)",
      shader: PASS_THROUGH,
      allowUnboundedLoops: true,
    });
    const bounded = createPostStage({
      name: "plain",
      slot: "display",
      kind: "look",
      label: "Plain (a look)",
      shader: PASS_THROUGH,
    });
    const off = createPostStage({
      name: "off",
      slot: "display",
      kind: "look",
      label: "Off (a look)",
      shader: PASS_THROUGH,
    });
    off.enabled = false;
    addView(engine).observer.stages = [lifted, bounded, off];
    engine.renderFrame();
    await loseAndRebuild(engine, lose, undefined, "the GPU hung");
    expect(lifted.enabled).toBe(false);
    expect(bounded.enabled).toBe(false);
    expect(lifted.error?.field).toBe("device");
    const suspended = engine.suspended;
    expect(suspended.map((s) => [s.name, s.unboundedLoops])).toEqual([
      ["marching", true],
      ["plain", false],
    ]);
    expect(suspended[0]!.reason).toContain("the GPU hung");
    expect(suspended[0]!.reason).toContain("unbounded loops");
    expect(suspended[1]!.reason).not.toContain("unbounded loops");
    const [report] = deviceReports(engine);
    expect(report).toContain(
      'A stage with unbounded loops was on when the GPU device was lost: "marching"',
    );
    expect(report).not.toContain('"off"');
    // Drawn on the replacement: still off.
    engine.renderFrame();
    expect(lifted.enabled).toBe(false);
    // The host turns one on: it is no longer suspended.
    lifted.enabled = true;
    expect(engine.suspended.map((s) => s.name)).toEqual(["plain"]);
    // On again: the loss no longer says why it isn't drawn.
    expect(lifted.error).toBeUndefined();
  });

  it("turns off a custom shader drawn with the loop check lifted, whose content then draws with its default material until it is on", async () => {
    quiet();
    const { engine, lose } = await engineOnLosable();
    const lifted = new CustomShader({
      label: "unbounded",
      fragment: "fn fragmentMain() {}",
    });
    lifted.loopCheckLifted = true;
    const bounded = new CustomShader({
      label: "bounded",
      fragment: "fn fragmentMain() {}",
    });
    const undrawn = new CustomShader({
      label: "undrawn",
      fragment: "fn fragmentMain() {}",
    });
    undrawn.loopCheckLifted = true;
    const world = engine.createWorld();
    const mesh = world.addMesh(createBox());
    for (const shader of [lifted, bounded]) {
      world.addDraw({ mesh, origin: v3.vec3(), model: m4.mat4(), shader });
    }
    addView(engine, world);
    engine.renderFrame();
    // Heard before the replacement is asked for.
    installFakeNavigator(fakeDevice({}));
    const lost = new Promise((resolve) =>
      engine.gpu.events.on("lost", resolve),
    );
    lose("the GPU hung");
    await lost;
    expect(lifted.enabled).toBe(false);
    expect(bounded.enabled).toBe(true);
    expect(undrawn.enabled).toBe(true);
    expect(engine.suspended).toEqual([
      {
        stage: lifted,
        name: "unbounded",
        unboundedLoops: true,
        reason:
          "It was on when the GPU device was lost (the GPU hung), with unbounded loops.",
      },
    ]);
    expect(deviceReports(engine)[0]).toContain('"unbounded"');

    // On a context (here the lost one's, as the world is), the bundle no
    // longer asks for the shader's pipelines while it is off.
    const ask = vi.spyOn(world.ctx.shaders, "pipeline");
    const generation = world.ctx.shaderBindings.generation;
    world.prepareFrame();
    expect(ask.mock.calls.some(([shader]) => shader === lifted)).toBe(false);
    expect(ask.mock.calls.some(([shader]) => shader === bounded)).toBe(true);
    // Turned on, the world records again and draws with it.
    lifted.enabled = true;
    expect(world.ctx.shaderBindings.generation).toBeGreaterThan(generation);
    ask.mockClear();
    world.prepareFrame();
    expect(ask.mock.calls.some(([shader]) => shader === lifted)).toBe(true);
    expect(engine.suspended).toEqual([]);
  });

  it("gives a style `enabled`, its shader's", () => {
    const style = new FeatureStyle({ color: "color('red')" });
    expect(style.enabled).toBe(true);
    style.enabled = false;
    expect(style.shader.enabled).toBe(false);
    style.shader.enabled = true;
    expect(style.enabled).toBe(true);
  });
});
