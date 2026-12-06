// An engine's rasterizer data: what its views' passes keep from tick to tick.
// The scene's half is `EngineScene`.
import { LIGHTS_SIZE } from "../../scene/lights.ts";
import { createShadowCascades } from "../../scene/shadows.ts";
import type { Sky } from "../../atmosphere/Sky.ts";
import type { GlareKernels } from "../post/glare.ts";
import type { TexturePool } from "../FrameGraph.ts";
import type { GpuTimer } from "../../gpu/GpuTimer.ts";
import type { ImageryProvider } from "../../globe/ImageryProvider.ts";
import type { CityLight } from "../../globe/cityLight.ts";
import type { View, HdrImage } from "../../scene/View.ts";
import type {
  ViewFrame,
  TargetFrame,
  OverlayResources,
} from "./viewFrameData.ts";
import type { RenderTarget } from "../../scene/renderTarget.ts";
import type { EnvironmentProbe } from "../../gpu/Environment.ts";
import { CountedPool, SlotKey } from "../../scene/containment.ts";
import { OnViews } from "../../scene/renderSeam.ts";
import type { PendingPick, QueuedPick } from "./picks.ts";
import type { OcclusionQueries } from "../../scene/occlusionFeedback.ts";
import type { PickDomainResources } from "./pickDomain.ts";
import type { ViewBlock } from "../layout.ts";
import type { HeightCapture } from "../../scene/heightCaptures.ts";
import type { PendingOperations } from "../../scene/pendingOperations.ts";

/** A view's environment probe (`EngineRaster.probes`). */
export interface ViewProbe {
  probe: EnvironmentProbe;
  key: Float64Array;
  /** The exposure it was built at (its sky is pre-exposed). */
  exposure: number;
  pending: boolean;
}

/** Where a view's city light was last read (`cityLightAt`). */
export interface CityLightPlace {
  city: CityLight;
  longitude: number;
  latitude: number;
  light: number;
}

// The raster's state on each view (rule 5: on the view, not in a table
// keyed by it). A view belongs to one engine, so one key each serves every
// engine's raster.
const VIEW_FRAME = new SlotKey<ViewFrame>("view frame");
const OVERLAY_RESOURCES = new SlotKey<OverlayResources>("overlay resources");
const PROBE = new SlotKey<ViewProbe>("environment probe");
const CITY_LIGHT_PLACE = new SlotKey<CityLightPlace>("city light place");

/** One per engine, made once with it, and filled by its constructor. */
export class EngineRaster {
  /**
   * The views the raster draws, in the order they were added: each holds
   * its target (`acquireTarget`) from when it is added until it is removed
   * (`releaseTarget`).
   */
  readonly views: View[] = [];
  /**
   * Each render target's shared state, counted by the views on it (rule 4,
   * the target pool). A view acquires its target when it is added and
   * releases it when it is removed; a view's target never changes. The
   * state ends at the last release. It holds no GPU memory of its own (its
   * texture view is the target's, from `RenderTarget.acquire`), so ending
   * it drops its references and lets it go.
   *
   * The count governs the state's lifetime only. Whether a target is
   * composited is decided each tick from the enabled views on it
   * (`TargetFrame.enabledViews`): a disabled view holds its target but
   * doesn't draw to it.
   */
  readonly targets = new CountedPool<RenderTarget, TargetFrame>(
    () => ({
      stamp: 0,
      view: undefined,
      clearedBy: undefined,
      enabledViews: 0,
    }),
    (frame) => {
      frame.view = undefined;
      frame.clearedBy = undefined;
    },
  );

  /** A view was added: it holds its target from now on. */
  acquireTarget(view: View): void {
    if (this.views.includes(view)) {
      return;
    }
    this.views.push(view);
    this.targets.acquire(view.target);
  }

  /** A view was removed: it lets go of its target, the last one ends it. */
  releaseTarget(view: View): void {
    const index = this.views.indexOf(view);
    if (index < 0) {
      return;
    }
    this.views.splice(index, 1);
    this.targets.release(view.target);
  }

  /** The real-time atmosphere and the sky drawn from it. */
  sky!: Sky;
  /** Glare's kernels, one per aperture, from a worker on first use. */
  glareKernels!: GlareKernels;
  pool!: TexturePool;
  timer!: GpuTimer;
  viewStaging!: GPUBuffer;
  viewData!: Float32Array;
  /**
   * Per view slot: a view block per shadow cascade (the sun's projection
   * and box, for culling and drawing the casters), and the receivers'
   * `Shadows` uniform; staged like the views' blocks.
   */
  cascadeData!: Float32Array;
  cascadeDataU32!: Uint32Array;
  cascadeStaging!: GPUBuffer;
  shadowData!: Float32Array;
  shadowStaging!: GPUBuffer;
  /** The night lights' mean around each view's camera (`cityLightAt`). */
  readonly cityLights = new WeakMap<ImageryProvider, CityLight>();
  readonly cityLightPlaces = new OnViews(CITY_LIGHT_PLACE, () => this.views);
  /** This tick's view's city light, cd/m² (`cityLightAt`). */
  viewCityLight = 0;
  /** Each drawn view's lights (lights.ts `packViewLights`), by slot. */
  lightStaging!: GPUBuffer;
  readonly lightData = new Float32Array(LIGHTS_SIZE / 4);
  readonly cascades = createShadowCascades();
  viewDataU32!: Uint32Array;
  /** Each drawn view's frame graph and what it keeps between ticks. */
  readonly viewFrames = new OnViews(VIEW_FRAME, () => this.views);
  readonly overlayResources = new OnViews(OVERLAY_RESOURCES, () => this.views);
  /**
   * Views lit by their atmosphere's environment: its probe, and the local
   * sun direction and altitude it was built for.
   */
  readonly probes = new OnViews(PROBE, () => this.views);
  /** The environment of a body without an atmosphere: black. */
  darkProbe: EnvironmentProbe | undefined;
  readonly pickReadback: GPUBuffer[] = [];
  /**
   * The pick pass's params, one buffer for each pick in a submission (they
   * are written before it, so picks can't share one), reused from the
   * first in the next submission (`pickParamsBuffer`).
   */
  readonly pickParams: { readonly buffers: GPUBuffer[]; used: number } = {
    buffers: [],
    used: 0,
  };
  pickResult!: GPUBuffer;
  readonly pickParamsData = new Uint32Array(4);
  /** The pick variant's targets and result (pickDomainResources), made when first picked. */
  pickDomain: PickDomainResources | undefined;
  /** Picks `encodePicks` was handed, for the tick's render to encode. */
  readonly queuedPicks: QueuedPick[] = [];
  /** Picks encoded in the tick under way, awaiting its submit and their readbacks. */
  readonly picks: PendingPick[] = [];
  /** Exposure meter readings this tick, mapped after submit. */
  readonly meters: Array<{
    view: View;
    readback: GPUBuffer;
    scratch: GPUBuffer[];
  }> = [];
  /** Depth ranges reduced this tick (`depthRange.slang`), mapped after submit. */
  readonly depthRanges: Array<{
    frame: ViewFrame;
    readback: GPUBuffer;
    scratch: GPUBuffer[];
  }> = [];
  /** Occlusion results encoded this tick (`occlusionPass`), mapped after submit. */
  readonly occlusionReads: Array<{
    view: View;
    viewId: number;
    list: OcclusionQueries;
    readback: GPUBuffer;
    words: number;
  }> = [];
  /** HDR images copied this tick (`View.readHdr`), mapped after submit. */
  readonly hdrReads: Array<{
    buffer: GPUBuffer;
    bytesPerRow: number;
    width: number;
    height: number;
    /** The pre-exposure of the image read: divided out. */
    exposure: number;
    /** The view's reads (`View.hdrReads`), and the ones this copy answers. */
    ops: PendingOperations<HdrImage>;
    ids: number[];
  }> = [];
  /**
   * Translucency's per-pixel lists ("exact", translucent.wgsl), shared by
   * the views (each clears and fills them in turn): the nodes they hold,
   * grown when a tick needed more (its count read back, one at a time).
   */
  lists?: GPUBuffer;
  listNodes = 0;
  listCountPending = false;
  /**
   * Readbacks in which a pixel's list was longer than the composite walks
   * (composite.slang `MAX_LIST_WALK`): its layers past that were left out.
   */
  listWalksCut = 0;
  readonly listCounts: GPUBuffer[] = [];
  /** Bound where a translucent pass doesn't read the lists or moments. */
  translucentDummies?: {
    buffer: GPUBuffer;
    zero: GPUTextureView;
    higher: GPUTextureView;
    /** For the meter, where the view draws no layers. */
    color: GPUTextureView;
  };
  readonly translucentData = new DataView(new ArrayBuffer(32));
  readonly presentData = new DataView(new ArrayBuffer(48));
  readonly adaptData = new Float32Array(4);
  /** The eye's local adaptation grid, sampled trilinearly. */
  adaptSampler?: GPUSampler;
  /** FXAA's image, sampled bilinearly. */
  fxaaSampler?: GPUSampler;
  readonly fxaaData = new DataView(new ArrayBuffer(32));
  readonly overlayColor = new Float32Array(4);
  viewBlock!: ViewBlock;
  /** Height captures (`addHeightCapture`). */
  readonly captures: HeightCapture[] = [];
  readonly commandBuffers: GPUCommandBuffer[] = [];
  frameNumber = 0;
  /** The targets this tick composites: on demand, those with more than one enabled view. */
  readonly compositedTargets = new Set<RenderTarget>();
  /** The worlds' rays cast, in total, when the last tick was counted. */
  raysCounted: number | undefined;
  readonly compositeClear: GPURenderPassColorAttachment = {
    view: undefined as never,
    clearValue: { r: 0, g: 0, b: 0, a: 1 },
    loadOp: "clear",
    storeOp: "store",
  };
  readonly compositePass: GPURenderPassDescriptor = {
    label: "composite.clear",
    colorAttachments: [this.compositeClear],
  };
  readonly copySource: GPUTexelCopyTextureInfo = {
    texture: undefined as never,
  };
  readonly copyDestination: GPUTexelCopyTextureInfo = {
    texture: undefined as never,
    origin: { x: 0, y: 0 },
  };
  cityLightRead = 0;
  cityLightSeen = 0;
}
