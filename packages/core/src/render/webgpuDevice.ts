// The WebGPU device (`RenderDevice`, scene/renderSeam.ts): the engine's GPU
// device, its render context and the sky's tables, the engine-wide
// rasterizer state (`EngineRaster`), each world's mirror and each view's
// renderer. `Engine` reaches the WebGPU renderer only through this object.
import { destroyGpu } from "../gpu/deferredDestroys.ts";
import { DEFAULT_SKY } from "../gpu/Environment.ts";
import { GpuDevice, type GpuDeviceOptions } from "../gpu/GpuDevice.ts";
import { enableGpuWork } from "../gpu/GpuWork.ts";
import { GpuTimer } from "../gpu/GpuTimer.ts";
import { runStartupProbes } from "../gpu/sampleRateProbe.ts";
import { RealtimeAtmosphere } from "../atmosphere/RealtimeAtmosphere.ts";
import { Sky } from "../atmosphere/Sky.ts";
import { deviceChoices, momentsStep, paths } from "../profile/paths.ts";
import { personas, type PersonaName } from "../profile/personas.ts";
import { support } from "../profile/support.ts";
import type { SupportReport } from "../profile/types.ts";
import { EARTH } from "../scene/Body.ts";
import type { Engine } from "../scene/Engine.ts";
import { LIGHTS_SIZE } from "../scene/lights.ts";
import {
  createRenderContext,
  SCENE_TARGETS,
  type RenderContext,
  type ShaderOverrides,
  type StartupChoices,
} from "../scene/RenderContext.ts";
import type {
  PickReadback,
  PickWindowRequest,
} from "../scene/query/picks/pickService.ts";
import type {
  RenderDevice,
  RenderTick,
  ViewRenderer,
} from "../scene/renderSeam.ts";
import { SHADOW_CASCADES, SHADOWS_STRIDE } from "../scene/shadows.ts";
import { shownWorld } from "../scene/shownWorld.ts";
import type { View } from "../scene/View.ts";
import type { World } from "../scene/World.ts";
import { TexturePool } from "./FrameGraph.ts";
import { PICK_PASS_BYTES, VIEW_STRIDE } from "./layout.ts";
import { GlareKernels } from "./post/glare.ts";
import { EngineRaster } from "./view/engineRaster.ts";
import { scratchFrame } from "./view/environment.ts";
import { updateExposure } from "./view/exposure.ts";
import { queuePicks } from "./view/picks.ts";
import { dropPersistent, render, renderPicks } from "./view/renderTick.ts";
import {
  scratchPlanes,
  scratchView,
  scratchViewProj,
} from "./view/viewBlocks.ts";
import { destroyViewFrame } from "./view/viewFrameData.ts";
import { WebGpuWorldMirror } from "./world/worldMirror.ts";

/** A wait that needs no wake: what it waits for is asked again. */
const noWake = (): void => {};

/** What opening the device made: the device, its context and the sky. */
export interface OpenedWebGpu {
  readonly gpu: GpuDevice;
  readonly ctx: RenderContext;
  readonly sky: Sky;
  /** The shader overrides the context was made with: a context made again takes them too. */
  readonly shaders?: ShaderOverrides;
}

/** One per engine, made by its constructor. */
export class WebGpuDevice implements RenderDevice {
  readonly kind = "webgpu" as const;
  /** It answers picks, through its pick pass (render/view/picks.ts). */
  readonly canPick = true;
  readonly gpu: GpuDevice;
  /**
   * The engine-wide rasterizer state the renderer's passes read: made
   * again, with the render context, on a replacement device.
   */
  get raster(): EngineRaster {
    return this.raster_;
  }
  /** The render context: made again on a replacement device after a loss (CS-1645). */
  get ctx(): RenderContext {
    return this.ctx_;
  }
  /**
   * Called once the render context is made again on a replacement device,
   * with the worlds whose content was on the lost one (the engine's).
   */
  rebuilt: ((stale: readonly World[]) => void) | undefined;
  /** @internal The last rebuild after a loss: settles when it is done or dropped (tests wait on it). */
  rebuilding: Promise<void> | undefined;
  private raster_: EngineRaster = new EngineRaster();
  private ctx_: RenderContext;
  private readonly shaders: ShaderOverrides | undefined;
  private readonly maxViews: number;
  private destroyed = false;
  /** The device's facts and support report, made once a device (again after device loss). */
  private facts_: GpuDevice["facts"] | undefined;
  private support_: SupportReport | undefined;

  /**
   * Requests the adapter and the device (clamped toward the persona
   * `emulating` names, if any): the one place that asks. `Engine.create`
   * calls it as it starts, beside the device choice's probes, and hands the
   * promise to `open` (CS-1712); `open` calls it itself when none is given.
   */
  static request(
    options: GpuDeviceOptions = {},
    emulating?: PersonaName,
  ): Promise<GpuDevice> {
    return GpuDevice.create(
      options,
      emulating && { name: emulating, facts: personas[emulating] },
    );
  }

  /**
   * Opens the device: takes the request (`requested`, or makes it), then
   * starts the startup probes and every pipeline
   * compile in one concurrent round. Only what uses another's result waits:
   * the sky follows the atmosphere's textures, the render context's view
   * bind groups follow the sky's, and the translucency lists follow the
   * paths the device's facts choose.
   */
  static async open(
    options: GpuDeviceOptions & { shaders?: ShaderOverrides } = {},
    emulating?: PersonaName,
    requested: Promise<GpuDevice> = WebGpuDevice.request(options, emulating),
  ): Promise<OpenedWebGpu> {
    const gpu = await requested;
    const { ctx, sky } = await WebGpuDevice.contextOn(gpu, options.shaders);
    return { gpu, ctx, sky, shaders: options.shaders };
  }

  /**
   * The render context and the sky on `gpu`'s device as it is now: at
   * startup, and on a replacement device after a loss (with the engine's
   * `errors`, which the context keeps).
   */
  private static async contextOn(
    gpu: GpuDevice,
    shaders: ShaderOverrides | undefined,
    errors?: RenderContext["errors"],
  ): Promise<{ ctx: RenderContext; sky: Sky }> {
    // One concurrent round: the probes, the atmosphere's and the sky's
    // pipelines, and the render context's start together. Each waits only
    // where it uses another's result:
    // - the sky's tables and bind groups are made from the atmosphere's
    //   textures, so the sky is made after the atmosphere (its pipelines
    //   compile beside it);
    // - the render context's view bind groups bind the sky's textures, so
    //   they are made after the sky (its pipelines compile beside it);
    // - the four translucency-list pipelines take their entry point from the
    //   sample-rate probe (the paths are chosen from the probes' facts).
    const probed = runStartupProbes(gpu.device);
    const atmosphere = RealtimeAtmosphere.create(gpu.device);
    const skyMade = Sky.create(gpu.device, atmosphere, SCENE_TARGETS);
    const choices: StartupChoices = {
      // The moments step follows the device's facts, not a probe.
      moments: momentsStep(gpu.facts),
      paths: probed.then(() => deviceChoices(gpu.facts).paths),
    };
    // A device lost while the round runs ends `create` (CS-1469), whether
    // or not the browser settles the round's compiles and reads on it. On a
    // replacement (`errors` given), it ends the rebuild, which drops it.
    const lost = gpu.device.lost.then((info): never => {
      throw new Error(
        errors
          ? `The replacement GPU device was lost while the render context was made again (${info.message})`
          : `Engine.create: the GPU device was lost while the engine started (${info.message})`,
      );
    });
    const round = Promise.all([
      skyMade,
      createRenderContext(
        gpu.device,
        choices,
        gpu.preferredCanvasFormat,
        skyMade.then((sky) => ({
          sunLight: sky.sunLight.createView(),
          aerialVolume: sky.aerialVolume.createView({ dimension: "3d" }),
          aerialScreen: sky.aerialScreen.createView({ dimension: "2d-array" }),
          air: sky.air,
          airTransmittance: sky.airTransmittance.createView({
            dimension: "2d-array",
          }),
          airScattering: sky.airScattering.createView({
            dimension: "2d-array",
          }),
        })),
        shaders,
        errors,
      ),
    ]);
    const [sky, ctx] = await Promise.race([round, lost]);
    return { ctx, sky };
  }

  /**
   * Counts the CPU-side GPU work between frames (`FrameStats.work`): wraps
   * WebGPU's methods once for the page. False where they aren't available.
   */
  static trackWork(): boolean {
    return enableGpuWork();
  }

  /** The engine-wide staging buffers, pools and blocks for `maxViews` views. */
  constructor(
    private readonly engine: Engine,
    opened: OpenedWebGpu,
    maxViews: number,
  ) {
    const { gpu, ctx, sky } = opened;
    this.gpu = gpu;
    this.ctx_ = ctx;
    this.shaders = opened.shaders;
    this.maxViews = maxViews;
    // A replacement device has facts of its own, and so a support report:
    // views resolve their looks again from them. The render context, the
    // sky and the engine-wide state are made again on it (`rebuild`).
    gpu.events.on("restored", (replacement) => {
      if (this.destroyed) {
        return;
      }
      this.facts_ = undefined;
      this.support_ = undefined;
      engine.wake();
      this.rebuilding = this.rebuild(replacement);
    });
    this.attach(ctx);
    this.setUp(sky);
  }

  /**
   * After a lost device, the render context on the replacement
   * (docs/design/wgsl-input.md, section 4.5; CS-1645): its pipelines,
   * buffers, textures and bind groups, the sky with the haze the host set,
   * the image-based lighting's sky the host set (`Environment.setSky`), and
   * the engine-wide state (staging buffers, pools, each view's frame, made
   * again as views draw). Worlds made on the lost device keep it: their
   * content lived only there (`rebuilt` names them). If the replacement is
   * lost too, or the engine destroyed, before this is done, it is dropped.
   */
  private async rebuild(replacement: GPUDevice): Promise<void> {
    const before = this.ctx_;
    // The replacement lost too: what is made on it is dropped, unreported
    // (the loss is reported).
    let lostAgain = false;
    void replacement.lost.then(() => {
      lostAgain = true;
    });
    const dropped = () =>
      this.destroyed || lostAgain || this.gpu.device !== replacement;
    let made: { ctx: RenderContext; sky: Sky };
    try {
      made = await WebGpuDevice.contextOn(
        this.gpu,
        this.shaders,
        before.errors,
      );
    } catch (error) {
      if (!dropped()) {
        before.errors.report(
          "device",
          `The render context couldn't be made again on the replacement GPU device: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return;
    }
    if (dropped()) {
      made.sky.atmosphere.destroy();
      made.sky.destroy();
      return;
    }
    const lost = this.raster_;
    const air = lost.sky.atmosphere;
    made.sky.setHaze(air.visibility, air.aerosol);
    // The host's image-based lighting sky; the new context set the default.
    const sky = before.environment.lastSky;
    if (sky !== DEFAULT_SKY) {
      made.ctx.environment.setSky(sky);
    }
    this.ctx_ = made.ctx;
    this.raster_ = new EngineRaster();
    // The views keep their targets: the new raster's target pool counts
    // them again, in the order they were added (rule 4, CS-1511).
    for (const view of lost.views) {
      this.raster_.acquireTarget(view);
    }
    this.attach(made.ctx);
    this.setUp(made.sky);
    // The lost device's own, kept on each view (rule 5): destroying them
    // there does nothing but let go, and each view's is made again as it
    // draws. The new raster reads the same slots, so they are cleared here.
    for (const view of lost.views) {
      const frame = lost.viewFrames.get(view);
      if (frame) {
        destroyViewFrame(frame);
      }
      lost.viewFrames.delete(view);
      lost.overlayResources.delete(view);
      lost.probes.delete(view);
      lost.cityLightPlaces.delete(view);
      dropPersistent(this.engine, view);
    }
    // HDR copies a tick that threw left unmapped: they settle (CS-1469).
    for (const read of lost.hdrReads.splice(0)) {
      for (const id of read.ids) {
        read.ops.fail(
          id,
          new Error(
            "View.readHdr: its readback failed (its copy was on the lost GPU device)",
          ),
        );
      }
    }
    destroyRaster(lost);
    before.shaderBindings.destroy();
    const stale = this.engine.worlds.filter((w) => w.ctx !== made.ctx);
    this.rebuilt?.(stale);
  }

  /** The context's hooks into this device: worlds' mirrors, the center pass's test. */
  private attach(ctx: RenderContext): void {
    const gpu = this.gpu;
    ctx.createMirror = (world) => this.createWorld(world);
    // The df64 center pass's self-test, on its first use (CS-955), loaded
    // then too: its answer is a fact of the device, so the support report is
    // made again.
    ctx.checkRouteCenters = async (test) => {
      const device = gpu.device;
      const { checkCenterPass } = await import("../gpu/centerPassProbe.ts");
      await checkCenterPass(device, test);
      if (gpu.device === device) {
        this.facts_ = undefined;
        this.support_ = undefined;
        ctx.paths = {
          ...ctx.paths,
          routeCenters: paths(gpu.facts).routeCenters,
        };
      }
    };
  }

  /** The engine-wide staging buffers, pools and blocks, on the context's device. */
  private setUp(sky: Sky): void {
    const { engine, ctx, maxViews } = this;
    const raster = this.raster;
    raster.sky = sky;
    const device = ctx.device;
    raster.pool = new TexturePool(device);
    raster.timer = new GpuTimer(device, ctx.paths.gpuTiming === "timestamps");
    raster.glareKernels = new GlareKernels(
      device,
      (aperture, size, signal) =>
        engine.scene.backgroundLoad("glareKernel", { aperture, size }, signal),
      () => engine.scene.revisions.bump("kernels"),
      (message) => ctx.errors.report("frame", message),
    );
    raster.viewData = new Float32Array((maxViews * VIEW_STRIDE) / 4);
    raster.viewDataU32 = new Uint32Array(raster.viewData.buffer);
    raster.viewStaging = device.createBuffer({
      label: "viewStaging",
      size: maxViews * VIEW_STRIDE,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    raster.cascadeData = new Float32Array(
      (maxViews * SHADOW_CASCADES * VIEW_STRIDE) / 4,
    );
    raster.cascadeDataU32 = new Uint32Array(raster.cascadeData.buffer);
    raster.cascadeStaging = device.createBuffer({
      label: "cascadeStaging",
      size: maxViews * SHADOW_CASCADES * VIEW_STRIDE,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    raster.shadowData = new Float32Array((maxViews * SHADOWS_STRIDE) / 4);
    raster.shadowStaging = device.createBuffer({
      label: "shadowStaging",
      size: maxViews * SHADOWS_STRIDE,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    raster.lightStaging = device.createBuffer({
      label: "lightStaging",
      size: maxViews * LIGHTS_SIZE,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    raster.viewBlock = {
      viewProj: scratchViewProj,
      viewRotation: scratchView,
      cameraPosition: engine.skyInputs.sunDirection,
      near: 0,
      aspect: 1,
      planes: scratchPlanes,
      sunDirection: engine.skyInputs.sunDirection,
      width: 1,
      height: 1,
      iblFrame: scratchFrame,
      lighting: {
        sunIlluminance: 0,
        environment: "procedural",
        diffuseIbl: 0,
        specularIbl: 0,
      },
      specularMaxLod: 0,
      exposure: 1,
      body: EARTH,
      aerial: undefined,
      moon: undefined,
      moonAir: 0,
      cityLights: true,
      time: 0,
      // TRANSITION_SECONDS until the engine sets its own (`EngineScene`).
      transitionSeconds: engine.scene.transitionSeconds,
    };
    raster.pickResult = device.createBuffer({
      size: PICK_PASS_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
  }

  /** What was observed about the device: one object a device, so a change of it is a new device. */
  get facts(): GpuDevice["facts"] {
    return (this.facts_ ??= this.gpu.facts);
  }

  /** What views can do on this device, in scene terms (`View.support`). */
  get support(): SupportReport {
    return (this.support_ ??= support(this.facts));
  }

  createWorld(world: World): WebGpuWorldMirror {
    return new WebGpuWorldMirror(world);
  }

  createRenderer(view: View): WebGpuViewRenderer {
    return new WebGpuViewRenderer(this.engine, view, this);
  }

  /** The one seam call for picks: queued here, encoded by the tick's `render`. */
  encodePicks(
    view: View,
    requests: readonly PickWindowRequest[],
  ): readonly PickReadback[] {
    // A view of a world whose content was on a lost device isn't drawn,
    // so nothing of it is picked.
    if (shownWorld(view).ctx !== this.ctx) {
      const error = new Error(
        "the view's world was made on a lost GPU device: give the view a world made since",
      );
      return requests.map(() => ({ mapped: Promise.reject(error) }));
    }
    // The pick kernels compile in the later round (CS-1720), and the engine
    // hands picks over only once they settle (`Engine.servePicks`). If one
    // failed, the engine's errors have it, and no pick is encoded.
    if (this.ctx.pipelines.featureState("picks", noWake, false) === "failed") {
      const error = new Error(
        'the pick kernels failed to compile (the engine\'s errors have it, kind "pipeline")',
      );
      return requests.map(() => ({ mapped: Promise.reject(error) }));
    }
    return queuePicks(this.engine, view, requests);
  }

  render(tick: RenderTick): void {
    if (tick.targets?.size === 0) {
      renderPicks(this.engine);
      return;
    }
    render(this.engine, tick.tilesetsUpdated, tick.targets, tick.views);
  }

  /** Destroys the engine-wide GPU state, then the device. */
  destroy(): void {
    this.destroyed = true;
    destroyRaster(this.raster);
    this.gpu.destroy();
  }
}

/** The engine-wide GPU state: pools, lists, timer, glare kernels and the sky. */
function destroyRaster(raster: EngineRaster): void {
  raster.pool.destroy();
  destroyGpu(raster.lists);
  raster.timer.destroy();
  raster.glareKernels.destroy();
  raster.sky.atmosphere.destroy();
  raster.sky.destroy();
}

/** What draws one view on the WebGPU device: its frame, image and probe. */
export class WebGpuViewRenderer implements ViewRenderer {
  constructor(
    private readonly engine: Engine,
    readonly view: View,
    private readonly device: WebGpuDevice,
  ) {}

  /** The device's support report: every view on a WebGPU device can do the same. */
  get support(): SupportReport {
    return this.device.support;
  }

  /** Its last frame's image exists (an idle pick reads it). */
  get rendered(): boolean {
    return this.engine.raster.viewFrames.get(this.view)?.rendered ?? false;
  }

  exposure(): number {
    return updateExposure(this.view);
  }

  /** Its persistent image, environment probe, frame and overlay resources. */
  destroy(): void {
    const { engine, view } = this;
    const raster = engine.raster;
    dropPersistent(engine, view);
    const probe = raster.probes.get(view);
    if (probe) {
      engine.ctx.environment.destroyProbe(probe.probe);
      raster.probes.delete(view);
    }
    const frame = raster.viewFrames.get(view);
    if (frame) {
      destroyViewFrame(frame);
    }
    raster.viewFrames.delete(view);
    destroyGpu(raster.overlayResources.get(view)?.buffer);
    destroyGpu(raster.overlayResources.get(view)?.params);
    raster.overlayResources.delete(view);
  }
}
