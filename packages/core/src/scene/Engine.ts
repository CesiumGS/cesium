import { shownWorld } from "./shownWorld.ts";
import type { OcclusionSwitch } from "./occlusionFeedback.ts";
import { Container, NodeSlots, SlotKey } from "./containment.ts";
import {
  EngineErrors,
  type EngineError,
  type EngineErrorKind,
  type EngineErrorLog,
  type Notice,
} from "../gpu/EngineErrors.ts";
import { RequestScheduler } from "../streaming/RequestScheduler.ts";
import type { GpuDevice, GpuDeviceOptions } from "../gpu/GpuDevice.ts";
import * as m4 from "../math/mat4.ts";
import * as v3 from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { RenderContext, ShaderOverrides } from "./RenderContext.ts";
import { startAfter, type LaterTrigger } from "./laterRound.ts";
import { claimEngineCopy } from "../core/engineCopy.ts";
import { createBox } from "./meshes.ts";
import { View, type Overlay, type ViewOptions } from "./View.ts";
import { SupportNotices, noticeMessage } from "../profile/notices.ts";
import { ViewProfile } from "../profile/viewProfile.ts";
import { reportLimits, reportWorldCapacities } from "./engineLimits.ts";
import { PostStage, PostStageError } from "./postStage.ts";
import {
  CanvasTarget,
  OffscreenTarget,
  type RenderTarget,
} from "./renderTarget.ts";
import { ViewLink, type ViewLinkOptions } from "./ViewLink.ts";
import type { AerosolType } from "../atmosphere/model.ts";
import { EARTH, MOON, type Body } from "./Body.ts";
import type { LoadedSkyPack, SkyPackManifest } from "../atmosphere/skyPack.ts";
import {
  HttpDataProvider,
  checkedDataProvider,
  isDataResourceProvider,
  type DataResourceProvider,
} from "../io/dataResources.ts";
import type { StarField } from "../atmosphere/stars.ts";
import { Camera } from "./Camera.ts";
import { World } from "./World.ts";
import type { FrameKey } from "../camera/frameResolver.ts";
import type { ClipFilter } from "../geometry/query.ts";
import {
  clipFilter,
  clipSetsOf,
  type ClipSet,
  type ClipsOption,
} from "./world/clips.ts";
import { curvilinearClipSets } from "./world/clipPlacement.ts";
import { CURVILINEAR_BUDGET_MS } from "./world/worldCurvilinearMaps.ts";
import type { Jobs, JobStats } from "../io/Jobs.ts";

/** What the jobs' apply phase may cost a tick, ms, by default (docs/design/job-system.md). */
export const JOB_BUDGET_MS = 4;
import { type AnchorHandle, type WorldOptions } from "./world/types.ts";
import { CameraLayer } from "../camera/CameraLayer.ts";
import { ANCHOR_EYE_REACH } from "./anchorEyes.ts";
import { reportDeepLighting } from "./lightingDepth.ts";
import { HeightClamping } from "./HeightClamping.ts";
import type { GlobeImageryOptions } from "../globe/GlobeImagery.ts";
import type { ImageryProvider } from "../globe/ImageryProvider.ts";
import type { TerrainProvider } from "../globe/TerrainProvider.ts";
import type { ContentDecode, TilesetDecode } from "../streaming/DrawSink.ts";
import {
  readTileTable,
  type TileTable,
  type TileTreeBuilder,
} from "../streaming/tileTable.ts";
import { decodeTilesetJson } from "../io/tilesetDecode.ts";
import type { ResourceRef } from "../io/requestPath.ts";
import type { Tileset3D } from "../streaming/Tileset3D.ts";
import type { TilesetOptions } from "../streaming/tilesetTypes.ts";
import type { Globe } from "../globe/Globe.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { ModelResource, ModelResourceOptions } from "./gltfModel.ts";
import type { ModelAnimationHost } from "./modelParts.ts";
import type { CustomShader } from "./CustomShader.ts";
import type { ObserverStage } from "./observer.ts";
import {
  createSpatialQueries,
  type RayQuery,
  type SpatialQueries,
} from "../query/queries.ts";
import { globeTarget, terrainBackend } from "../query/terrainBackend.ts";
import { drawBackend } from "../query/drawBackend.ts";
import {
  tickSlices,
  type SliceScheduler,
  type TickSlices,
} from "../core/bulk.ts";
import { castFrameRays } from "../query/frameRays.ts";
import { castTilesetRays } from "../query/geometryBackend.ts";
import { updateTilesets } from "./tileSelection.ts";
import { whenReady, type WhenReadyOptions } from "./engineReady.ts";
import { engineSources } from "./engineSources.ts";
import type { OpenOptions, SourceRuntime } from "../source/runtime.ts";
import type { SourceContent } from "../source/content.ts";
import type { AssetRef } from "../source/types.ts";
import {
  loadGltfFile,
  decodeTileContent,
  compileShader,
  loadModel,
  uploadModelTo,
  loadTileset,
  adoptTileset,
  addTileset,
  addTerrain,
  addEllipsoid,
  removeTileset,
} from "./engineContent.ts";
import {
  type HeightCapture,
  sampleHeightMostDetailed,
  addHeightCapture,
  removeHeightCapture,
} from "./heightCaptures.ts";
import type { GpuWork } from "../gpu/GpuWork.ts";
import { EngineScene } from "./engineScene.ts";
import { REVISION_NAMES } from "./revisions.ts";
import type { ViewSkyInputs } from "./viewSky.ts";
import type { EngineRaster } from "../render/view/engineRaster.ts";
import { WebGpuDevice, type OpenedWebGpu } from "../render/webgpuDevice.ts";
import {
  chooseDevice,
  mayChooseWebgpu,
  probeWebgpu,
  warnFallback,
  type DeviceChoice,
  type Probes,
  type LimitsOption,
  type RendererOption,
} from "./deviceChoice.ts";
import { headlessContext } from "./headlessContext.ts";
import {
  OnViews,
  type DeviceHost,
  type RenderDevice,
  type ViewRenderer,
} from "./renderSeam.ts";
import { PickService } from "./query/picks/pickService.ts";
import type { PersonaName, Webgl2PersonaName } from "../profile/personas.ts";
import {
  emptyGeometry,
  type GeometryStats,
} from "../render/view/geometryStats.ts";

/** What `Engine.gpuSample` is where no GPU time is measured: no samples, every time unavailable. */
const NO_GPU_SAMPLE = Object.freeze({
  samples: 0,
  tick: 0,
  ms: Number.NaN,
  spanMs: Number.NaN,
  wallMs: Number.NaN,
  intervalMs: Number.NaN,
  inFrameUntimedMs: Number.NaN,
  betweenFramesMs: Number.NaN,
  markerSpanMs: Number.NaN,
  passes: Object.freeze({}),
});

/**
 * The WebGL 2 tier, loaded when the device choice needs it: a chunk of its
 * own, so WebGPU users never load it (`scripts/checkBundle.mjs`). The only
 * edge into `src/webgl2/` (test/importBoundary.test.ts).
 */
const loadWebgl2 = () => import("../webgl2/index.ts");
/**
 * How long the render context's later round waits for the content workers
 * to answer before it starts anyway (CS-1720, `Engine.orderLaterRound`), ms:
 * a page with no content has workers that never answer. A pipeline something
 * needs sooner starts when it is asked for. A judgment, untuned: no
 * measurement backs the value yet.
 */
const LATER_ROUND_WAIT_MS = 1000;

/** When the later round started, and what started it (`Engine.laterRoundStarted`). */
interface LaterRoundStart {
  readonly trigger: LaterTrigger;
  readonly at: number;
}
/** `Engine.pipelinesReady` on a WebGL 2 engine: nothing compiles after `create`. */
const PIPELINES_MADE: Promise<void> = Promise.resolve();
type Webgl2Tier = Awaited<ReturnType<typeof loadWebgl2>>;

// `LimitsOption` and the device's `LimitsTier` are the same tiers: a tier added
// to one and not the other fails the build, in either direction. Types only,
// so the module keeps no effect of its own (@cesium/core's `sideEffects`).
type AssertTrue<T extends true> = T;
type SameTiers<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type LimitsTiersAgree = AssertTrue<
  SameTiers<LimitsOption, NonNullable<GpuDeviceOptions["limits"]>>
>;

/**
 * A stage a lost GPU device turned off (`Engine.suspended`): a post stage
 * that was on, or a custom shader (a style's too) that ran with unbounded
 * loops. It stays off on the replacement device until the host sets its
 * `enabled` back to true.
 */
export interface SuspendedStage {
  /**
   * The stage: set its `enabled` to true to draw it again. For a
   * `FeatureStyle`, this is the style's own custom shader
   * (`FeatureStyle.shader`): setting either's `enabled` does the same.
   */
  readonly stage: ObserverStage | CustomShader;
  /** Its name: a post stage's `name`, a custom shader's `label`. */
  readonly name: string;
  /** Whether it ran with the loop check lifted (`allowUnboundedLoops`). */
  readonly unboundedLoops: boolean;
  /** Why it is off, with the device's own message. */
  readonly reason: string;
}

export interface EngineOptions {
  /** Which adapter the browser should prefer (WebGPU's `powerPreference`). */
  powerPreference?: "low-power" | "high-performance";
  /** Recreate the device automatically after an unexpected loss. Default true. */
  recoverFromLoss?: boolean;
  /** Which limits the WebGPU device gets (default `base`). */
  limits?: LimitsOption;
  /**
   * How many views the engine holds at once (default 16). `addView` throws
   * at the limit. A view's draw-record mask is one bit of a 32-bit word
   * (`Engine.viewBit`), so the most that can work is 32: a larger value
   * makes `addView` throw "At most 32 views can have view masks." at the
   * 33rd. A removed view frees its place (and its bit) for the next one.
   * The limit sizes the engine-wide per-view GPU buffers when the engine is
   * made, so it can't change after.
   */
  maxViews?: number;
  /** What the curvilinear map fits may cost a frame, ms (default 4): `WorldCurvilinearMaps.frame`'s budget. */
  curvilinearBudgetMs?: number;
  /** What the jobs' apply phase may cost a tick, ms (default 4): `Engine.jobBudgetMs`. */
  jobBudgetMs?: number;
  /** Replace built-in shaders with complete WGSL modules (e.g. from Slang). */
  shaders?: ShaderOverrides;
  /**
   * Where this engine's workers read the decoders' WebAssembly
   * (`draco_decoder.wasm`, `basis_transcoder.wasm`) by name, in place of the
   * engine's own files (CS-808): for a host that serves them itself. Each is
   * checked against its pin (`DECODER_WASM_SHA256`) whatever serves it.
   * The engine's worker pool holds it; the engine never disposes it.
   */
  decoders?: DataResourceProvider;
  /**
   * The Earth air's visibility, km (default 60, a clear day; null: the
   * reference atmosphere's own, about 220 km).
   */
  visibility?: number | null;
  /** What the haze is made of (default "continental"). */
  aerosol?: AerosolType;
  /**
   * Every support notice that warns throws instead (default false): a
   * pinned step that can't run on this device, an unsupported feature that
   * matters, a hard limit. From `addView`, and from `renderFrame` or the
   * tick when a view's look changes (the loop reports it in `errors`).
   */
  strict?: boolean;
  /**
   * Support notices that warn do so once in the console (default true).
   * False keeps the console quiet; the notices are still in `errors`.
   */
  warnings?: boolean;
  /**
   * The device the engine draws with (default "auto"): WebGPU, then WebGL 2
   * with a warning once, with the reason, if WebGPU is missing. "webgpu" and
   * "webgl2" force one (and `create` rejects, naming what is missing, if it
   * can't run); under `strict` "auto" throws instead of falling back. The
   * probe runs where the engine will.
   */
  renderer?: RendererOption;
  /**
   * Runs the device with what a persona lacks hidden, so a developer sees
   * the look on weak hardware, and the fallback paths run outside CI. A
   * WebGPU persona (`intel-uhd-4k`, `swiftshader`, `no-float32-blendable`
   * …) runs on WebGPU: the device gets only the features both have, the
   * lower limits tier, and the persona's adapter for the cost rules. A
   * WebGL 2 persona (`webgl2-basic`: the floor, no clip control, no
   * multi-draw) runs on WebGL 2. It can only remove capabilities, and a
   * real slow GPU's timings can't be emulated. The inspector shows it; the
   * engine never keeps it.
   */
  emulate?: PersonaName | Webgl2PersonaName;
  /**
   * Where the content workers' script is (a URL or a path, read against the
   * page). By default the engine starts the script built beside the
   * library, found from the library's own URL. Name your own copy to serve
   * it yourself: a page that loads the library from a CDN can then keep
   * WebAssembly out of its own Content Security Policy, since the workers
   * (Draco, meshopt and Basis decoding) take their policy from the response
   * that serves this script, as long as it is from the page's origin (a
   * script from another origin starts through a `blob:` URL that takes the
   * page's policy). Serve the whole `assets/` folder the script is in, since
   * its chunks and wasm are found from its URL. The script is named by the
   * release: `assets/worker-<version>.js` in `@cesium/core`'s `dist/` (with
   * the package's version), and `assets/worker-<version>.mjs` beside the
   * browser build (`cesium.mjs`). The Slang
   * compiler's and the Moon map's workers are not affected. `create`
   * rejects, before it opens a device, when this isn't a URL.
   */
  workerUrl?: string | URL;
}

export interface FrameStats {
  /** Smoothed main-thread time spent in `renderFrame`, ms. */
  cpuMs: number;
  /**
   * Smoothed GPU time inside our passes, ms (NaN without `timestamp-query`):
   * the time any of them ran, overlapping passes counted once.
   */
  gpuMs: number;
  /** Smoothed GPU span from first pass start to last pass end, ms. */
  gpuSpanMs: number;
  /**
   * Smoothed latency of a measured frame, ms (NaN until one arrives):
   * submit to done on the CPU clock, waiting behind earlier frames
   * included. How late the image is, not what the frame costs.
   */
  gpuWallMs: number;
  /**
   * Smoothed time between consecutive frames finishing, ms, while the GPU
   * was busy back to back (NaN when it idled before the latest measured
   * frame): what a frame costs the GPU, untimed work included.
   */
  gpuIntervalMs: number;
  /**
   * Smoothed time inside a frame's encoder, between its first and last
   * marker, that no timed pass covered (copies, clears, work between
   * passes), ms. NaN until a marked frame arrives.
   */
  gpuInFrameUntimedMs: number;
  /**
   * Smoothed gap from the previous frame's last marker to the next one's
   * first, ms, while the GPU was busy back to back; NaN when it idled.
   */
  gpuBetweenFramesMs: number;
  /**
   * CPU-side GPU work (queue writes, copies, submits, resources created)
   * since the frame before; set once `trackGpuWork()` was called.
   */
  work?: GpuWork;
  views: number;
  draws: number;
  /** Indirect draw calls per view (one per batch). */
  batches: number;
  /**
   * Triangles submitted by the latest rendered frame: for each view drawn,
   * its world's shown batches' index counts / 3, times their draw items
   * (instances count each). Counted on the CPU, before the GPU's culling
   * trims it, so an upper bound; patch and point draws aren't counted.
   */
  triangles: number;
  /** `triangles` over the drawn views' pixels (their drawing buffers). */
  trianglesPerPixel: number;
  /**
   * What the latest rendered frame submitted, by kind (`GEOMETRY_KINDS`),
   * counted on the CPU from the worlds' batches and recounted only when a
   * world's draw list changes. Before the GPU's culling; patch draws count
   * as draws only.
   */
  geometry: GeometryStats;
  /** Rays cast (`World.castRays`: height queries and clamping, queries) since the frame before. */
  raysCast: number;
  /** Frames rendered since start (on demand: only frames something changed). */
  framesRendered: number;
  /** Frames the GPU rejected (validation): each drew nothing. */
  rejectedFrames: number;
  /**
   * The last tick rendered nothing (on demand, nothing changed), or the
   * loop sleeps (`Engine.wake`).
   */
  idle: boolean;
  /** Environments rebuilt from an atmosphere since start (`ViewLighting`). */
  environmentBuilds: number;
  /** Ticks the loop has run since start (`start`), rendering or not. */
  tick: number;
  /** The last render's main-thread time, ms, unsmoothed (`cpuMs` is smoothed). */
  lastCpuMs: number;
  /**
   * The job system's apply phase in the last tick (docs/design/job-system.md): what it
   * applied and its time, and the jobs queued, running and arrived.
   */
  jobs: JobStats;
  /**
   * Why the last tick ran, as `TICK_REASONS` bits: what woke the loop and
   * what the tick found to do. A recorder's (`widgets/recorder.ts`).
   */
  tickReasons: number;
}

/**
 * The bits of `FrameStats.tickReasons`, by name. A tick that rendered shows
 * what changed (`camera` to `world`); every tick shows why it ran at all
 * (`wake` to `loading`).
 */
export const TICK_REASONS = [
  "camera", // a view's fingerprint changed: camera, viewport, lighting...
  "global", // the sun, or the set of enabled views, changed
  "state", // engine-wide state changed: the sky, kernels made, a read-back... (`Revisions`)
  "uniforms", // a custom shader's uniform or texture changed
  "tiles", // a tileset is selecting or streaming
  "world", // a world's draws changed what a view sees
  "pick", // a pick waiting for a frame
  "wake", // `wake()` outside a tick: a watcher, a load ended, an upload
  "animation", // a tick listener or the camera layer is still moving something
  "continuous", // the render mode draws every animation frame
  "loading", // content still loading or settling, clamping busy
  "transition", // tiles are changing level on screen (`View.lodTransitions`)
  "jobs", // finished jobs wait for the apply phase (`Engine.jobBudgetMs`)
] as const;

/** `FrameStats.tickReasons` bits, by their place in `TICK_REASONS`. */
const bit = (name: (typeof TICK_REASONS)[number]): number =>
  1 << TICK_REASONS.indexOf(name);
const REASON_CAMERA = bit("camera");
const REASON_GLOBAL = bit("global");
const REASON_STATE = bit("state");
const REASON_UNIFORMS = bit("uniforms");
const REASON_TILES = bit("tiles");
const REASON_WORLD = bit("world");
const REASON_PICK = bit("pick");
const REASON_WAKE = bit("wake");
const REASON_ANIMATION = bit("animation");
const REASON_CONTINUOUS = bit("continuous");
const REASON_LOADING = bit("loading");
const REASON_TRANSITION = bit("transition");
const REASON_JOBS = bit("jobs");

/** Whether `view` has `readHdr`s waiting for its next render. */
function hdrReadsWaiting(view: View): boolean {
  return view.pendingHdrReads.length > 0 || view.pendingGlareReads.length > 0;
}

/** Ends a view's `readHdr`s (CS-1469): those waiting reject, and so does every one after. */
function endHdrReads(view: View, error: () => unknown): void {
  view.pendingHdrReads.length = 0;
  view.pendingGlareReads.length = 0;
  view.hdrReads.close(error);
}

/** What a wait a removal or a destroy ends rejects with: an `AbortError`, as an aborted `fetch`'s. */
function ended(message: string): DOMException {
  return new DOMException(message, "AbortError");
}

/** Values in one view's on-demand fingerprint (see `viewChanged`). */
const VIEW_KEY_LENGTH = 60;
/** Values in the engine's fingerprint (see `globalChanged`). */
const GLOBAL_KEY_LENGTH = 25;

/** Copies `length` numbers of `value` into `out`, refusing a shorter one. */
function copyInto(
  out: Float64Array,
  value: ArrayLike<number>,
  length: number,
  name: string,
): void {
  if (value.length < length) {
    throw new RangeError(
      `Engine.${name}: ${value.length} numbers; it takes ${length}.`,
    );
  }
  for (let i = 0; i < length; i++) {
    out[i] = value[i]!;
  }
}

/**
 * Whether `next`'s first `n` differ from `key`'s; copies them into `key`.
 * NaN equals NaN here (`Object.is`), so a NaN set once draws once, not on
 * every tick after.
 */
function copyChanged(
  key: Float64Array,
  next: ArrayLike<number>,
  n: number,
): boolean {
  let changed = false;
  for (let i = 0; i < n; i++) {
    if (!Object.is(key[i], next[i])) {
      changed = true;
      key[i] = next[i]!;
    }
  }
  return changed;
}

/**
 * One view's overlays as its last drawn tick read them (`overlaysChanged`):
 * per overlay, its `count`, `color`'s four components, its `positions`
 * array by identity, and a weighted sum of the positions' values (so values
 * written in place show). Internal: it is how a wake after an overlay
 * changed draws the view, not a documented contract (`Overlay`).
 */
interface OverlayKey {
  values: number[];
  arrays: Float64Array[];
}

/** Values per overlay in `OverlayKey.values`. */
const OVERLAY_KEY_STRIDE = 6;

// The engine's state on each view (rule 5: on the view, not in a table
// keyed by it). It ends with the view (`View.slots`).
/** What draws the view (`Engine.renderers`). */
const RENDERER = new SlotKey<ViewRenderer>("view renderer");
/** The view's camera in its body anchor, and what it was computed from (`bodyCamera`). */
const BODY_CAMERA = new SlotKey<{
  camera: Camera;
  version: number;
  revision: number;
  anchor: AnchorHandle | undefined;
  tick: number;
}>("body camera");
/** The anchors the view's eye was last too far from, reported once (`reportFarAnchors`). */
const FAR_ANCHORS = new SlotKey<Set<AnchorHandle>>("far anchors");
/** What stops watching the view's camera and canvas (`watchView`). */
const UNWATCH = new SlotKey<() => void>("view watch");
/** The fingerprint of the view's last rendered tick (`viewChanged`). */
const VIEW_KEY = new SlotKey<Float64Array>("view key");
/** The view's overlays as its last rendered tick read them (`viewChanged`). */
const OVERLAY_KEY = new SlotKey<OverlayKey>("overlay key");

/** Whether `value` differs from `values[index]`; stores it there. */
function putChanged(values: number[], index: number, value: number): boolean {
  if (index < values.length && Object.is(values[index], value)) {
    return false;
  }
  values[index] = value;
  return true;
}

/**
 * Whether `overlays` differ from `key`, the last drawn tick's; copies them
 * into `key`. It reads each overlay's fields and never writes them, so a
 * host's frozen or sealed overlay, or a class's instance, works as a plain
 * object. Cost: six numbers and one reference per overlay per tick, and a
 * pass over each overlay's `count` vertices for the weighted sum, as the
 * view's fingerprint always did. Allocation-free once the list stops growing.
 */
function overlaysChanged(
  key: OverlayKey,
  overlays: readonly Overlay[],
): boolean {
  const { values, arrays } = key;
  let changed = arrays.length !== overlays.length;
  for (let i = 0; i < overlays.length; i++) {
    const overlay = overlays[i]!;
    const positions = overlay.positions;
    if (arrays[i] !== positions) {
      arrays[i] = positions;
      changed = true;
    }
    const color = overlay.color;
    const at = i * OVERLAY_KEY_STRIDE;
    // Each value is stored, whichever differs: `putChanged` comes first.
    changed = putChanged(values, at, overlay.count) || changed;
    changed = putChanged(values, at + 1, color[0]) || changed;
    changed = putChanged(values, at + 2, color[1]) || changed;
    changed = putChanged(values, at + 3, color[2]) || changed;
    changed = putChanged(values, at + 4, color[3]) || changed;
    // Positions written in place: a weighted sum moves when a value does.
    let sum = 0;
    for (let k = 0; k < overlay.count * 3; k++) {
      sum += positions[k]! * (k + 1);
    }
    changed = putChanged(values, at + 5, sum) || changed;
  }
  // What left the list is no longer held.
  arrays.length = overlays.length;
  values.length = overlays.length * OVERLAY_KEY_STRIDE;
  return changed;
}

/** Options for a globe surface: terrain or the ellipsoid. */
export interface GlobeOptions extends TilesetOptions {
  /**
   * The frame the globe's terrain and imagery are placed in (`Globe.frame`):
   * its anchor is bound to it, so a curvilinear edge between it and the camera's
   * root draws the globe through it. Default the body-fixed frame. Needs a
   * frame resolver that binds anchors.
   */
  frame?: FrameKey;
  /**
   * Imagery draped on the surface (one per world for now). A promise lets
   * the surface's tiles load while the imagery's metadata resolves (1.x
   * starts terrain without waiting for imagery); none is shown without it.
   */
  imagery?: ImageryProvider | Promise<ImageryProvider | undefined>;
  imageryOptions?: GlobeImageryOptions;
  /**
   * The Earth at night, as light the surface emits (cities, roads, ships):
   * an image of it (e.g. NASA's Black Marble, ion asset 3812),
   * its brightest white `CITY_LIGHTS_LUMINANCE`. Seen at night (by day the
   * sunlit ground is ten thousand times brighter).
   */
  lights?: ImageryProvider | Promise<ImageryProvider | undefined>;
}

/** The capacities of the world a view without a world draws (`Engine.emptyWorld`), which holds nothing, and of the warm-up world. */
const EMPTY_WORLD: WorldOptions = Object.freeze({
  maxDraws: 1,
  maxMaterials: 1,
  vertexBytes: 4096,
  indexBytes: 4096,
});

/**
 * The engine: a WebGPU device with its pipelines, workers and sky, and the
 * worlds and views drawn with them (`Engine.create`). Several views, and
 * several `Viewer`s, can share one.
 *
 * Lifetime: make an engine or a viewer in an effect, destroy it in the
 * effect's cleanup, and nothing more is needed when React's StrictMode or
 * a fast refresh runs the effect, its cleanup and the effect again at once:
 *
 * ```ts
 * useEffect(() => {
 *   let canceled = false;
 *   let viewer: Viewer | undefined;
 *   void Viewer.create(container.current!, options).then((made) => {
 *     if (canceled) made.destroy(); // the cleanup ran first
 *     else viewer = made;
 *   });
 *   return () => {
 *     canceled = true;
 *     viewer?.destroy();
 *   };
 * }, []);
 * ```
 *
 * - `destroy()` may come at any time after `create` resolves, while the
 *   engine or viewer is still starting included: loads in flight stop
 *   quietly (no console errors, no "device lost"), and nothing is left
 *   behind (device, buffers, workers, listeners, observers).
 * - A wait that a destroy ends rejects with an `AbortError` (a
 *   `DOMException`, as an aborted `fetch` does): `engine.pipelinesReady`
 *   when it hasn't settled, and `engine.whenReady(view)` when the engine,
 *   the view's world or the view (`removeView`) is destroyed first, or
 *   already was. Test `error.name === "AbortError"`, never the message. A
 *   cleanup that destroys while an effect awaits one of them gives that
 *   effect this rejection, so catch it there
 *   (`.catch((e) => { if (e.name !== "AbortError") throw e; })`). Nothing
 *   is left pending, and no listener or timer a wait registered outlives
 *   the destroy. A promise that settled before keeps its outcome. A
 *   shader swap (`ModelPlacement.setShader` with `swap: "whenReady"`)
 *   still waiting for its pipelines ends with its world, and its model
 *   keeps the shader it had.
 * - A `create` still in flight can't be canceled: destroy what it gives
 *   when it resolves, as above.
 * - `Viewer.create` on a container whose previous viewer is still being
 *   made waits for that one and takes over the engine it leaves (its
 *   device, pipelines, workers and sky), so the effect's second run costs
 *   no second device. A viewer's own engine is destroyed a task after the
 *   viewer, unless another viewer takes it over first.
 * - Frame catalogs made with a `signal` (the viewer's are) share their
 *   frames store's loads: the second run fetches nothing again
 *   (`FrameCatalogOptions.signal`).
 * - A canvas passes from a destroyed engine to a new one: a `CanvasTarget`
 *   on it configures its WebGPU context for the new engine's device. An
 *   `OffscreenTarget` makes its texture again on the new device.
 * - `Engine.create` alone, destroyed and made again, makes a second device:
 *   to keep one, share the engine (`ViewerOptions.engine`, several views).
 *
 * Every asynchronous call settles: each promise the engine and its views,
 * worlds and tilesets give (`Engine.create`, loads, picks, readbacks, ray
 * casts and height samples, waits, and the jobs its workers run) resolves
 * or rejects, on success, on failure, on cancellation and on teardown.
 * None is left pending. Each call's own documentation says how it settles
 * on failure; across them:
 *
 * - A failure rejects with what failed (a request's `FetchError`, a
 *   worker's or a readback's error, a compiler's messages), or resolves to
 *   undefined with a report in `errors` where the call says so (a pick that
 *   fails reports kind "pick"; a refused sky pack warns).
 * - Cancellation (its `signal` aborted) and teardown (the engine, or the
 *   view, world, tileset or clamp the call waits on, destroyed or removed
 *   first, or already) reject with an `AbortError`, as above, with no
 *   exception: a pick, a ray cast and a clamp's `whenSettled` included. A
 *   pick that simply finds nothing still resolves to undefined.
 * - A lost device fails what it held: a readback rejects, a pick resolves
 *   to undefined with a report, and `Engine.create` and `pipelinesReady`
 *   reject, naming the loss.
 * - A content worker that fails (its script doesn't load, an error escapes
 *   it, or its reply can't be read) is ended at once, and so is one that
 *   gives no answer for 30 s; the jobs it held reject, and the next job
 *   starts a fresh worker.
 * - What waits for a render (picks, `View.readHdr`, `whenReady`, a
 *   tileset's ray queries) needs the loop running (`start`) or
 *   `renderFrame`, and wakes an on-demand loop itself. A disabled view
 *   isn't rendered: what waits on it waits until it is enabled or removed.
 * - A load whose request is in flight at a destroy settles by the
 *   request's own limits: it rejects with a timeout error when the origin
 *   gives no first byte (the default policy rearms that timer, from 15 s up
 *   to 60 s, while the origin answers other requests; CS-146 sets limits per
 *   origin), none more in 10 s, or the whole request passes 180 s.
 */
export class Engine {
  /**
   * @internal Rasterizer data: staging buffers, view targets, picks, pass
   * descriptors. The WebGPU renderer's: throws on a WebGL 2 engine.
   */
  get raster(): EngineRaster {
    return this.webgpu("raster").raster;
  }
  /** @internal The engine's device (`RenderDevice`): the renderer is reached through it. */
  readonly device: RenderDevice;
  /**
   * @internal The pick query service: the only place a pick settles
   * (scene/query/picks/pickService.ts). It hands each tick's requests to
   * the device's `encodePicks` and settles from its readbacks.
   */
  readonly pickService: PickService;
  /** @internal Which device was chosen and why (the inspector shows it). */
  readonly choice: DeviceChoice;
  private readonly webgpu_: WebGpuDevice | undefined;
  private readonly errors_: EngineErrors;

  /** The WebGPU device, or a throw naming `what` where the engine draws with WebGL 2. */
  private webgpu(what: string): WebGpuDevice {
    if (!this.webgpu_) {
      throw new Error(
        `Engine.${what} belongs to the WebGPU renderer, and this engine draws with WebGL 2 (${this.choice.reason}).`,
      );
    }
    return this.webgpu_;
  }
  /**
   * @internal The support notices (src/profile/notices.ts): recorded in
   * `errors`, warned once, thrown under `strict`.
   */
  readonly notices: SupportNotices;
  /** @internal What draws each view (`ViewRenderer`), made when the view is added. */
  readonly renderers = new OnViews(RENDERER, () => this.views);
  /** @internal Scene data: view ids and motion, tick timing, selection scratch. */
  readonly scene: EngineScene = new EngineScene();

  /**
   * @internal The engine's job system (docs/design/job-system.md): its
   * content workers and its worker groups, which end with the engine. A
   * client that runs a worker of its own (the Moon map, a b-rep kernel or
   * section client, a Slang compile) takes it as its `jobs` option, so its
   * jobs are scheduled and counted here. The shape app jobs grow from
   * (`engine.jobs.run`, CS-100).
   */
  get jobs(): Jobs {
    return this.scene.workers.jobs;
  }

  /**
   * @internal The WebGPU device (`Capabilities`, limits). Throws on a WebGL 2
   * engine: read `choice` and `device.facts`. Hosts read it with `gpuOf`
   * from the GPU entry, so the main API names no GPU type (CS-28).
   */
  get gpu(): GpuDevice {
    return this.webgpu("gpu").gpu;
  }
  readonly worlds: World[] = [];
  readonly views: View[] = [];
  readonly links: ViewLink[] = [];
  /**
   * Each view's rig and render root, and each world's frame resolver and
   * scene clock (plan 5a's call 23). A view starts on the default rig,
   * which costs nothing per tick; a rig set with `cameras.setRig` places
   * the view's anchors each tick.
   */
  readonly cameras: CameraLayer;
  /** Streamed 3D Tiles tilesets, updated before each frame. */
  readonly tilesets: Tileset3D[] = [];
  /**
   * The query interface for rays (spec section 7.10, `query/queries.ts`):
   * asynchronous, batched, standing queries, three-way answers that
   * improve. The rays are in the coordinates of the query's anchor (the
   * Earth's: Earth-fixed), in the world of its view, else of its anchor,
   * else the engine's only world. The terrain target is the globe under
   * that anchor (a ray under an anchor with none answers "unknown",
   * `"unsupported"`), traced exactly on the CPU; the draws target is
   * `World.castRays` on the GPU, unknown over streamed tiles not drawn.
   * Hidden tilesets (`show: false`) are not part of what rays meet: their
   * draws aren't cast against, nor their tiles counted unknown. Standing
   * queries look again after each tick (`onAfterTick`).
   */
  readonly queries: SpatialQueries = createSpatialQueries(
    {
      terrain: terrainBackend(
        (query) => {
          const route = this.queryRoute(query);
          return globeTarget(
            this.tilesets,
            route.world,
            query.anchor,
            route.viewMask ?? 0xffffffff,
          );
        },
        (query) => this.queryClips(query),
      ),
      draws: drawBackend((query) => {
        const route = this.queryRoute(query);
        const clips = this.queryClips(query);
        return {
          world: route.world,
          options: {
            ...(query.anchor && { anchor: query.anchor }),
            ...(route.viewMask !== undefined && { viewMask: route.viewMask }),
            ...(clips && { clips }),
          },
          key: `${route.world.id}/${query.anchor?.slot ?? 0}/${route.viewMask ?? "all"}/${clips ? this.queryClipsKey(query) : "none"}`,
          // Where these aren't drawn the cast tests nothing: unknown there.
          tilesets: this.tilesets
            .filter(
              (t) =>
                t.world === route.world &&
                !t.isGlobe &&
                t.show &&
                t.anchor === query.anchor,
            )
            .map((t) => t.root),
        };
      }),
    },
    {
      revision: (query) => {
        const { world } = this.queryRoute(query);
        // Draws come, go and change views as tiles load and selections
        // move (terrain's too), and terrain clips change; draws under an
        // anchor also move with its nodes. Clips a query applies change
        // with the world's clips and the view's mask.
        return (
          world.contentRevision +
          (query.targets.includes("draws") ? world.transformRevision : 0) +
          ((query.clips ?? (query.view ? "view" : "none")) === "none"
            ? 0
            : world.clipsRevision + (query.view?.clipMaskRevision ?? 0))
        );
      },
      loading: (query) => {
        const { world } = this.queryRoute(query);
        return this.tilesets.some(
          (t) =>
            t.world === world &&
            t.anchor === query.anchor &&
            query.targets.includes(t.isGlobe ? "terrain" : "draws") &&
            !t.idle,
        );
      },
      onTick: (listener) => this.onAfterTick(() => listener()),
      frameRays: (query, signal) => {
        const { world } = this.queryRoute(query);
        return castFrameRays(
          query,
          {
            world,
            resolver: this.cameras.resolver(world),
            anchorQueries: this.queries,
            tilesetRays: (tileset, rays, asked) => {
              const body = tileset.anchor.body;
              const clips = this.queryClips(asked, tileset.anchor);
              return castTilesetRays(tileset, rays, {
                ...(body?.terrainBand && { band: body.terrainBand }),
                ...(body && { ellipsoid: body.ellipsoid }),
                ...(clips && { clips }),
              });
            },
          },
          signal,
        );
      },
      check: (query) => {
        void this.queryRoute(query);
        void this.queryClips(query);
      },
      report: (error) => this.reportLoopError("a standing query", error),
      // A standing query is a dependent of what it names (CS-1049, rule 3).
      ended: (query) => {
        const { view, world, anchor } = query;
        if (
          view !== undefined &&
          (view.disposed || view.owner !== this.token)
        ) {
          return "its view was removed";
        }
        if (world !== undefined && world.destroyed) {
          return "its world was disposed";
        }
        if (
          view === undefined &&
          world === undefined &&
          anchor !== undefined &&
          !this.worlds.some((w) => w.anchorOf(anchor) === anchor)
        ) {
          return `its anchor ${anchor.name} is in no world of this engine`;
        }
        return undefined;
      },
      // A view without a world (CS-1405) is asked nothing until it has one.
      idle: (query) =>
        query.view !== undefined && query.view.world === undefined,
      worldOf: (query) => {
        try {
          return this.queryRoute(query).world;
        } catch {
          return undefined;
        }
      },
      contain: (child) =>
        this.container.contain(child, "Engine.queries.standing"),
    },
  );
  /**
   * Keeps content with a `heightReference` on terrain and collision
   * tilesets as they load (`heightReference` placements).
   */
  readonly clamping = new HeightClamping(
    () => this.tilesets,
    (world) => {
      let mask = 0;
      for (const view of this.views) {
        if (view.enabled && view.world === world) {
          mask |= this.viewBit(view);
        }
      }
      return mask >>> 0;
    },
    (world, positions, tilesets, body) =>
      this.sampleHeightMostDetailed(world, positions, { tilesets, body }),
    () => this.wake(),
  );
  /**
   * Where bulk work runs (`runBulk`'s `scheduler`): in slices inside the
   * loop's ticks, 4 ms a tick, keeping the loop awake while work is queued
   * and registering no listener while idle. Destroying the engine rejects
   * what is still queued with an `AbortError`.
   */
  private readonly bulkSlices: TickSlices = tickSlices((listener) =>
    this.onTick(listener),
  );
  readonly bulk: SliceScheduler = this.bulkSlices;
  readonly stats: FrameStats = {
    cpuMs: 0,
    gpuMs: Number.NaN,
    gpuSpanMs: Number.NaN,
    gpuWallMs: Number.NaN,
    gpuIntervalMs: Number.NaN,
    gpuInFrameUntimedMs: Number.NaN,
    gpuBetweenFramesMs: Number.NaN,
    views: 0,
    draws: 0,
    batches: 0,
    triangles: 0,
    trianglesPerPixel: 0,
    geometry: emptyGeometry(),
    raysCast: 0,
    framesRendered: 0,
    rejectedFrames: 0,
    idle: false,
    environmentBuilds: 0,
    tick: 0,
    lastCpuMs: 0,
    jobs: {
      memory: "transfer",
      slicing: 0,
      queued: 0,
      running: 0,
      waiting: 0,
      applied: 0,
      applyMs: 0,
      appliedTotal: 0,
      canceledTotal: 0,
      groups: {},
    },
    tickReasons: 0,
  };
  /**
   * Starts counting the CPU-side GPU work between frames (`FrameStats.work`):
   * queue writes, copies, submits, resources created. Wraps WebGPU's
   * methods once for the page; nothing is counted before it is called.
   * False where WebGPU's classes aren't available.
   */
  trackGpuWork(): boolean {
    return WebGpuDevice.trackWork();
  }
  /**
   * Smoothed GPU time per pass, ms, by pass name (shadow cascades added
   * up): where `stats.gpuMs` goes. Empty without `timestamp-query`.
   */
  get gpuPasses(): Record<string, number> {
    return this.webgpu_?.raster.timer.passes ?? {};
  }
  /**
   * What occlusion culling left undrawn in the views' latest readouts
   * (`occlusionCulling`): draw items (instances counted each) and their whole
   * triangles, and the views that culled by occlusion in their last render.
   * A tick or two late; a view that doesn't cull adds nothing.
   */
  get occlusionCullStats(): {
    views: number;
    draws: number;
    triangles: number;
  } {
    let views = 0;
    let draws = 0;
    let triangles = 0;
    for (const view of this.views) {
      const cull = this.webgpu_?.raster.viewFrames.get(view)?.cull;
      if (cull?.active) {
        views++;
        draws += cull.hidden.draws;
        triangles += cull.hidden.triangles;
      }
    }
    return { views, draws, triangles };
  }
  /**
   * What occlusion feedback has answered, over the views, since start:
   * boxes asked about, verdicts changed, and boxes the latest results found
   * hidden. A recorder's.
   */
  get occlusionStats(): { queries: number; flips: number; hidden: number } {
    let queries = 0;
    let flips = 0;
    let hidden = 0;
    for (const view of this.views) {
      queries += view.occlusionState.queries;
      flips += view.occlusionState.flips;
      hidden += view.occlusionState.hidden;
    }
    return { queries, flips, hidden };
  }
  /**
   * The latest measured render's GPU time and its passes' (ms, unsmoothed),
   * the `FrameStats.tick` it belongs to (a result arrives a few ticks late),
   * and how many results have arrived: a recorder's. `ms` is the time any
   * timed pass ran; `spanMs` runs from the first pass's start to the last
   * one's end; `wallMs` is the submit's latency (NaN if it hadn't arrived);
   * `intervalMs` is the time since the previous frame finished, set only
   * when the GPU was busy back to back (else NaN), so `intervalMs - ms` is
   * the untimed share. `inFrameUntimedMs` is the part of it inside the
   * frame's encoder (between its first and last marker, less the timed
   * passes); `betweenFramesMs` is the gap between the previous frame's last
   * marker and this one's first (NaN when the GPU idled).
   */
  get gpuSample(): {
    samples: number;
    tick: number;
    ms: number;
    spanMs: number;
    wallMs: number;
    intervalMs: number;
    inFrameUntimedMs: number;
    betweenFramesMs: number;
    markerSpanMs: number;
    passes: Readonly<Record<string, number>>;
  } {
    const t = this.webgpu_?.raster.timer;
    if (!t) {
      // WebGL 2's GPU time comes from a timer query where there is one (CS-36 onwards).
      return NO_GPU_SAMPLE;
    }
    return {
      samples: t.samples,
      tick: t.lastSample.tag,
      ms: t.lastSample.ms,
      spanMs: t.lastSample.spanMs,
      wallMs: t.lastSample.wallMs,
      intervalMs: t.lastSample.intervalMs,
      inFrameUntimedMs: t.lastSample.inFrameUntimedMs,
      betweenFramesMs: t.lastSample.betweenFramesMs,
      markerSpanMs: t.lastSample.markerSpanMs,
      passes: t.lastSample.passes,
    };
  }
  /**
   * "onDemand" (default): `start()` renders a frame only when something
   * visible changed (a camera, view, world, the sun, streamed content);
   * "continuous": every animation frame. `renderFrame()` always renders.
   *
   * On demand, the loop also stops asking for animation frames once
   * nothing is changing, and wakes (`wake`) for what changes:
   * - a camera (`Camera.version`, which `fov`, `near` and every method
   *   bump);
   * - a view's fingerprinted state (its world, viewport, observer,
   *   lighting, background, sun disk, aerial perspective, clear color,
   *   output encoding, debug view, LOD transitions, enabled; viewport, observer and lighting also
   *   written in place) or a pick;
   * - a world's draws, a custom shader's uniforms or textures;
   * - a tileset's content, settings or selection knobs
   *   (`tileset.selection.maximumScreenSpaceError`);
   * - a canvas resized (its CSS box; `CanvasTarget.fixedPixelRatio`; an
   *   `OffscreenCanvas`'s width or height);
   * - the sun, the stars' turn and the Moon (`sunDirection`,
   *   `icrfToFixed`, `moonPosition`, `moonAxes`), the sky's maps and haze;
   * - every other setting of a view (`shadows`, `fxaa`, its `overlays`
   *   list...) and of the engine (`occlusionCulling`, `occlusionFeedback`);
   * - height clamping and captures, and tick listeners still busy
   *   (`onTick`).
   *
   * Each is a dirty flag: a setter, a version or a fingerprint entry, so
   * there is nothing to ask a render for. A camera's `position`,
   * `direction` and `up` written in place are fingerprinted; `version++`
   * after the write wakes the loop to see them (CS-1775). Overlays are the
   * exception (deprecated, CS-1858): after changing one outside a tick,
   * call `wake` (`Overlay`).
   *
   * An application's per-frame work belongs in the engine's frames, not a
   * `requestAnimationFrame` loop of its own: what moves the scene (an
   * animation, a flight) in `onTick`, returning true while it runs; DOM
   * placed against the canvas in `onAfterTick`. A tick listener that always
   * returns true keeps the loop awake for ever.
   */
  get renderMode(): "onDemand" | "continuous" {
    return this.renderMode_;
  }
  set renderMode(mode: "onDemand" | "continuous") {
    this.renderMode_ = mode;
    this.wake();
  }
  private renderMode_: "onDemand" | "continuous" = "onDemand";
  /**
   * Unit vector toward the sun in Earth-fixed axes. Placeholder until the
   * 1.x sun model lands. Set it by assigning (the three numbers are
   * copied), which wakes the loop; it reads as an array that can't be
   * written in place.
   */
  get sunDirection(): ArrayLike<number> & Iterable<number> {
    return this.sun_;
  }
  set sunDirection(value: ArrayLike<number>) {
    copyInto(this.sun_, value, 3, "sunDirection");
    this.wake();
  }
  private readonly sun_: Vec3 = v3.vec3(1, 0, 0);
  /**
   * The celestial frame's rotation to Earth-fixed axes (row-major 3 × 3,
   * `icrfToFixed(time)`): turns the stars. Identity until set (the Viewer
   * sets it from its clock, with the sun). Set by assigning (copied), as
   * `sunDirection`.
   */
  get icrfToFixed(): ArrayLike<number> & Iterable<number> {
    return this.icrf_;
  }
  set icrfToFixed(value: ArrayLike<number>) {
    copyInto(this.icrf_, value, 9, "icrfToFixed");
    this.wake();
  }
  private readonly icrf_ = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  /**
   * The Moon's center, meters from the Earth's center in Earth-fixed axes
   * (`moonPosition(time)` turned by `icrfToFixed`): drawn in the sky (its
   * phase from the sun) and lighting the scene at night. Undefined (the
   * default): no Moon; the Viewer sets it from its clock. Set by assigning
   * (copied), as `sunDirection`.
   */
  get moonPosition(): (ArrayLike<number> & Iterable<number>) | undefined {
    return this.moonShown_ ? this.moon_ : undefined;
  }
  set moonPosition(value: ArrayLike<number> | undefined) {
    this.moonShown_ = value !== undefined;
    if (value) {
      copyInto(this.moon_, value, 3, "moonPosition");
    }
    this.wake();
  }
  private readonly moon_ = new Float64Array(3);
  private moonShown_ = false;
  /**
   * The Moon's axes in Earth-fixed axes (`moonAxes(time)` turned by
   * `icrfToFixed`): `[0..2]` toward its longitude and latitude 0, `[3..5]`
   * its north pole; its face turns with them (libration). Undefined: it
   * faces the Earth's center, north to the ecliptic's pole. Set by
   * assigning (copied), as `sunDirection`.
   */
  get moonAxes(): (ArrayLike<number> & Iterable<number>) | undefined {
    return this.moonAxesGiven_ ? this.moonAxes_ : undefined;
  }
  set moonAxes(value: ArrayLike<number> | undefined) {
    this.moonAxesGiven_ = value !== undefined;
    if (value) {
      copyInto(this.moonAxes_, value, 6, "moonAxes");
    }
    this.wake();
  }
  private readonly moonAxes_ = new Float64Array(6);
  private moonAxesGiven_ = false;
  /**
   * @internal The four above as the renderer reads them (`viewSkyInputs`):
   * the engine's own arrays.
   */
  readonly skyInputs: ViewSkyInputs = ((engine: Engine) => ({
    sunDirection: engine.sun_,
    icrfToFixed: engine.icrf_,
    get moonPosition() {
      return engine.moonShown_ ? engine.moon_ : undefined;
    },
    get moonAxes() {
      return engine.moonAxesGiven_ ? engine.moonAxes_ : undefined;
    },
  }))(this);

  /** @internal The WebGPU render context. Throws on a WebGL 2 engine. */
  get ctx(): RenderContext {
    return this.webgpu("ctx").ctx;
  }
  /** Content request windows per origin, shared by all tilesets. */
  readonly requests = new RequestScheduler();
  private readonly freeViewIds: number[] = [];
  /** Each view number's generation: it moves on when a view gives the number back. */
  private readonly viewGenerations = new Uint32Array(32);
  /** The highest view number ever handed out (-1: none yet). */
  private highestViewId = -1;

  /**
   * A free view number. One a removed view held is cleared from every mask
   * in the engine's worlds first (CS-1049, rule 2): what was shown in the
   * removed view isn't shown in the new one. A mask with bits past every
   * number handed out was built as a complement and stays whole
   * (`World.clearViewBit`).
   */
  private takeViewId(): number {
    const id = this.freeViewIds.pop()!;
    if (this.viewGenerations[id]! > 0) {
      const bit = (1 << id) >>> 0;
      const highest = this.highestViewId;
      const handedOut =
        highest >= 31 ? 0xffffffff : ((1 << (highest + 1)) - 1) >>> 0;
      for (const world of this.worlds) {
        world.clearViewBit(bit, handedOut);
      }
      if (this.emptyWorld_ !== undefined && !this.emptyWorld_.destroyed) {
        this.emptyWorld_.clearViewBit(bit, handedOut);
      }
    }
    this.highestViewId = Math.max(this.highestViewId, id);
    return id;
  }
  /**
   * What fitting the draws' curvilinear maps may cost a frame, ms (docs/design/geometry-through-placement-review.md): fits
   * past it wait for the next frame, their draws held hidden or drawn at
   * their last fit, and the loop stays awake while any wait.
   */
  curvilinearBudgetMs = CURVILINEAR_BUDGET_MS;
  /**
   * What the jobs' apply phase may cost a tick, ms (docs/design/job-system.md): the
   * main-thread steps of finished worker jobs (a terrain tile's decode
   * completion, a refit) run at the end of each tick in request-priority
   * order until it is spent, and the rest wait for the next tick. At least
   * one runs per tick.
   */
  jobBudgetMs = JOB_BUDGET_MS;
  private readonly maxViews: number;
  private frameHandle = 0;
  /** An animation frame is requested for the loop (`start`). */
  private scheduled = false;
  /** Inside the loop's frame (its tick listeners and tick): wakes then are held for its end. */
  private ticking = false;
  /**
   * A wake during the tick, after the tick listeners (a tileset's `request`
   * listener moving a camera, say): the tick may have read the state
   * before the change, so the next frame runs (`needsTicks`).
   */
  private wokenInTick = false;
  /** A listener added inside the frame: the next frame runs it. */
  private listenerAdded = false;
  /** Why the coming tick runs (`FrameStats.tickReasons`), collected until it does. */
  private reasons = 0;
  private readonly tickListeners: Array<(now: number) => boolean> = [];
  private readonly afterTickListeners: Array<(now: number) => void> = [];
  /** Placed models with a playing animation (`modelAnimation`), by world. */
  private readonly animationSteps: Array<{ world: World; step: () => void }> =
    [];
  /**
   * What `stepAnimations` runs: a copy of `animationSteps`, made again only
   * when that changed, so a tick copies nothing while the list holds.
   */
  private readonly animationRun: Array<() => void> = [];
  private animationStepsChanged = false;
  /**
   * @internal What placed models' animations play on (CS-1563): their
   * world's scene clock (`cameras.setClock`; 0 seconds without one), stepped
   * once a tick after the tick listeners, which move the clock. It keeps no
   * tick going by itself: a playing clock wakes the loop.
   */
  readonly modelAnimation: ModelAnimationHost = {
    seconds: (world) => this.cameras.clock(world)?.seconds ?? 0,
    animate: (world, step) => {
      const entry = { world, step };
      this.animationSteps.push(entry);
      this.animationStepsChanged = true;
      return () => {
        const i = this.animationSteps.indexOf(entry);
        if (i >= 0) {
          this.animationSteps.splice(i, 1);
          this.animationStepsChanged = true;
        }
      };
    },
  };
  private readonly globalKey = new Float64Array(GLOBAL_KEY_LENGTH).fill(
    Number.NaN,
  );
  private readonly scratchGlobal = new Float64Array(GLOBAL_KEY_LENGTH);
  /** `Revisions.values` as the last tick saw them (`stateChanged`). */
  private readonly stateKey = new Float64Array(REVISION_NAMES.length);
  private readonly scratchKey = new Float64Array(VIEW_KEY_LENGTH);
  private readonly dirtyTargets = new Set<RenderTarget>();
  /** Views added so far, which name each view's notices (`ViewProfile.scope`). */
  private profiledViews = 0;
  /** The warm-up's own view is drawing (`warmUp`): no notices. */
  private warming = false;

  private constructor(
    choice: DeviceChoice,
    opened: OpenedWebGpu | undefined,
    webgl2: Webgl2Tier | undefined,
    maxViews: number,
    options: Pick<EngineOptions, "strict" | "warnings" | "decoders"> = {},
  ) {
    this.choice = choice;
    // Engine-wide state that changes wakes the loop (`Revisions`).
    this.scene.revisions.wake = () => this.wake();
    // The workers' requests take the origins' derived timers, and report
    // their samples and failures to the same scheduler (CS-146).
    this.scene.workers.network = this.requests;
    // A `Retry-After` pause ends: tiles that waited on it ask again. They
    // didn't keep the loop ticking meanwhile (`Tileset3D.needsFrames`).
    this.requests.onResume = () => {
      for (const tileset of this.tilesets) {
        tileset.changed();
      }
      this.wake();
    };
    if (options.decoders) {
      this.scene.workers.useDecoders(options.decoders);
    }
    // A WebGL 2 engine has no render context to own its errors: it makes its own.
    this.errors_ = opened ? opened.ctx.errors : new EngineErrors();
    this.notices = new SupportNotices(
      this.errors_,
      options.strict ?? false,
      options.warnings ?? true,
    );
    if (opened) {
      this.webgpu_ = new WebGpuDevice(this, opened, maxViews);
      this.device = this.webgpu_;
      this.wireContext(opened.ctx);
    } else {
      const host: DeviceHost = {
        views: this.views,
        report: (kind, message) => void this.errors_.report(kind, message),
        wake: () => this.wake(),
        drewFrame: (views) => {
          this.stats.framesRendered++;
          this.stats.views = views;
          this.stats.idle = false;
        },
      };
      this.device = new webgl2!.Webgl2Device(choice.webgl2!, host);
    }
    this.cameras = CameraLayer.make({
      views: this.views,
      wake: () => this.wake(),
      errors: this.errors_,
    });
    const device = this.device;
    this.pickService = new PickService({
      canPick: () => device.canPick,
      report: (message) => void this.errors_.report("pick", message),
      wake: () => this.wake(),
      tick: () => this.stats.tick,
    });
    if (opened) {
      this.watchGpu(opened);
    }
    this.maxViews = maxViews;
    for (let id = Math.min(maxViews, 32) - 1; id >= 0; id--) {
      this.freeViewIds.push(id);
    }
  }

  /**
   * The WebGPU device's errors and its loss, which stop what is on: the post
   * stages, and the custom shaders that ran with unbounded loops
   * (docs/design/wgsl-input.md, section 4.5). The render context is made
   * again on the replacement device (`WebGpuDevice`, CS-1645).
   */
  private watchGpu({ gpu }: OpenedWebGpu): void {
    // Uncaptured device errors join the engine's (logged once each there).
    gpu.events.on("error", (error) =>
      this.errors_.report("device", error.message),
    );
    // A hung stage is one way to lose the device. Those that were on stay off.
    gpu.events.on("lost", (info) => this.suspendOnLoss(info.message));
    // Lost again soon after, or no replacement: nothing is drawn.
    gpu.events.on("unrecovered", (message) =>
      this.errors_.report("device", message),
    );
    this.webgpu_!.rebuilt = (stale) => this.contextRebuilt(stale);
  }

  /** What a lost device turned off, and why (`suspended`). */
  private readonly suspensions: SuspendedStage[] = [];
  /** Stops watching each suspended stage's `enabled` (`suspended`). */
  private readonly suspensionWatches = new Map<
    ObserverStage | CustomShader,
    () => void
  >();

  /**
   * The stages a lost GPU device turned off, and why: every post stage that
   * was on, and every custom shader or style that was drawn with the loop
   * check lifted (docs/design/wgsl-input.md, section 4.5). Each stays off,
   * on the replacement device too, until the host sets its `enabled` back
   * to true, which takes it off this list: so a stage that hangs can't lose
   * the device twice on its own.
   */
  get suspended(): readonly SuspendedStage[] {
    // Post stages and custom shaders leave the list as they are turned on
    // (`watchSuspension`); a stage that records its own passes has a plain
    // `enabled`, so it is read here.
    return this.suspensions.filter((e) => !e.stage.enabled);
  }

  /** Who hears `onContextRestored`. */
  private readonly restoredListeners: Array<
    (suspended: readonly SuspendedStage[]) => void
  > = [];

  /**
   * Hears each time the engine's render context is made again on a
   * replacement GPU device after a loss; returns the unsubscribe. It is
   * called once per successful rebuild, after the replacement's context is
   * made and in use (so a listener can make a world with `createWorld`
   * that is drawn) and after `suspended` is final for that loss. Its
   * argument is a snapshot of `suspended` then: a stage the host turns on
   * later stays in it. It isn't called at first start, nor when recovery
   * stops because the replacement was lost within 60 seconds of the
   * first loss: the host sees `Engine.errors` ("device") only, and the
   * engine draws nothing. Worlds made before the loss aren't drawn: make
   * their content again in a new world. The later pipelines are still
   * being made when it is called: await `pipelinesReady` for them.
   *
   * @experimental What draws after a lost device is not settled (CS-1937),
   * so this may change in a minor release.
   */
  onContextRestored(
    listener: (suspended: readonly SuspendedStage[]) => void,
  ): () => void {
    this.restoredListeners.push(listener);
    return () => {
      const i = this.restoredListeners.indexOf(listener);
      if (i >= 0) {
        this.restoredListeners.splice(i, 1);
      }
    };
  }

  /** Takes `stage` off `suspended` once its `enabled` is set to true. */
  private watchSuspension(stage: ObserverStage | CustomShader): void {
    if (this.suspensionWatches.has(stage)) {
      return;
    }
    const resumed = () => {
      if (!stage.enabled) {
        return;
      }
      this.suspensionWatches.get(stage)?.();
      this.suspensionWatches.delete(stage);
      const i = this.suspensions.findIndex((e) => e.stage === stage);
      if (i >= 0) {
        this.suspensions.splice(i, 1);
      }
    };
    if (stage instanceof PostStage) {
      stage.watch(resumed);
      this.suspensionWatches.set(stage, () => stage.unwatch(resumed));
    } else if ("onEnabledChange" in stage) {
      this.suspensionWatches.set(stage, stage.onEnabledChange(resumed));
    }
  }

  private suspendOnLoss(message: string): void {
    const detail = `The GPU device was lost (${message}).`;
    const reason = `It was on when the GPU device was lost (${message}).`;
    const liftedReason = `${reason.slice(0, -1)}, with unbounded loops.`;
    const stages = new Set(
      this.views.flatMap((v) => v.observer.stages.filter((s) => s.enabled)),
    );
    // A post stage or custom shader says so; a stage that records its own
    // passes (`StageInfo`) has no loop check to lift.
    const lifted = (stage: ObserverStage | CustomShader): boolean =>
      (stage as { loopCheckLifted?: boolean }).loopCheckLifted === true;
    const suspend = (stage: ObserverStage | CustomShader, name: string) => {
      const unboundedLoops = lifted(stage);
      const entry: SuspendedStage = {
        stage,
        name,
        unboundedLoops,
        reason: unboundedLoops ? liftedReason : reason,
      };
      const known = this.suspensions.findIndex((e) => e.stage === stage);
      if (known >= 0) {
        this.suspensions[known] = entry;
      } else {
        this.suspensions.push(entry);
      }
      this.watchSuspension(stage);
    };
    for (const stage of stages) {
      if (stage instanceof PostStage) {
        stage.fail(new PostStageError(stage.name, "device", detail));
      }
      stage.enabled = false;
      suspend(stage, stage.name);
    }
    // Custom shaders (styles' too) that content drew with the loop check
    // lifted: off, so their content draws with its default material.
    const shaders = this.webgpu_!.ctx.shaderBindings.drawn().filter(
      (shader) => shader.enabled && shader.loopCheckLifted,
    );
    for (const shader of shaders) {
      shader.enabled = false;
      suspend(shader, shader.label);
    }
    const quoted = (names: readonly string[]) =>
      names.map((n) => `"${n}"`).join(", ");
    const parts = [detail];
    if (stages.size > 0) {
      parts.push(
        `Post stages on, now off: ${quoted([...stages].map((s) => s.name))}.`,
      );
    }
    const unbounded = [
      ...[...stages].filter(lifted).map((s) => s.name),
      ...shaders.map((s) => s.label),
    ];
    if (unbounded.length > 0) {
      parts.push(
        `A stage with unbounded loops was on when the GPU device was lost: ${quoted(unbounded)}; it stays off until its \`enabled\` is set to true (\`Engine.suspended\`).`,
      );
    }
    this.errors_.report("device", parts.join(" "));
  }

  /**
   * The render context was made again on the replacement device: its hooks
   * into the engine, the stars, and a word on each world whose content was
   * on the lost device (`stale`), which isn't drawn.
   */
  private contextRebuilt(stale: readonly World[]): void {
    this.wireContext(this.webgpu_!.ctx);
    const sky = this.webgpu_!.raster.sky;
    if (this.starField) {
      sky.setStarField(this.starField);
    }
    if (this.moonMapSet) {
      this.moonMapSet = false;
      this.errors_.report(
        "device",
        "The Moon's map was on the lost GPU device: the Moon is a uniform disk until `setMoonMap` is called again.",
      );
    }
    for (const world of stale) {
      this.errors_.report(
        "device",
        `World ${world.id}'s content was on the lost GPU device, and the replacement device doesn't have it: views of it aren't drawn or picked, and its height captures (\`addHeightCapture\`) aren't drawn either. Make its content again in a new world (\`createWorld\`), set the views' \`world\` to it, and remove the old one (\`removeWorld\`).`,
      );
    }
    // The later round starts at once: the content workers answered long ago.
    this.webgpu_!.ctx.pipelines.startLater();
    this.scene.revisions.bump("kernels");
    this.scene.revisions.bump("sky");
    this.wake();
    // Last: the context is in use and the suspended list is final.
    const suspended = this.suspended;
    for (const listener of this.restoredListeners.slice()) {
      try {
        listener(suspended);
      } catch (error) {
        this.errors_.report(
          "device",
          `A listener of onContextRestored threw: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /** The render context's hooks into the engine: its wakes and revisions. */
  private wireContext(ctx: RenderContext): void {
    ctx.wake = () => this.wake();
    ctx.kernelsMade = () => this.scene.revisions.bump("kernels");
    ctx.environment.changed = () => this.scene.revisions.bump("environment");
    ctx.shaderBindings.wake = ctx.wake;
  }

  /**
   * Makes an engine: it chooses the renderer (WebGPU, else WebGL 2), opens
   * the device and makes the pipelines a first frame draws with (the sky,
   * the globe's tiles, plain meshes and the render passes), then resolves.
   * Startup gives three promises, each for a different question:
   *
   * - `Engine.create` resolves once the engine can draw a first frame. The
   *   rest of its pipelines (lines, point sets, instances, patch draws and
   *   translucency) and the kernels of features a first frame doesn't show
   *   (ambient occlusion, FXAA, overlays, picks, ray casts, culling by
   *   occlusion and the tiles' occlusion queries, point sets, patch draws,
   *   translucency) compile after it, starting once the content workers
   *   answer (or a second after `create`). A draw, a feature, a pick or a
   *   ray cast that needs one waits until it is made, never with a
   *   stand-in; until culling by occlusion's are made, a view culls by its
   *   frustum alone.
   * - `engine.pipelinesReady` resolves once every pipeline the engine
   *   makes at startup is made, those too. Few pages need it: a draw
   *   waits for its own pipelines.
   * - `engine.whenReady(view)` resolves once a view's frames show what its
   *   world's draws should, those that waited for a pipeline included. For
   *   a loading indicator, this is the one to wait for.
   *
   * It rejects if the device can't be opened, a first frame's pipeline
   * fails to compile, or the device is lost before it resolves, naming the
   * loss.
   */
  static async create(options: EngineOptions = {}): Promise<Engine> {
    // Checked first, so a bad URL never leaves a device open.
    if (
      options.workerUrl !== undefined &&
      !URL.canParse(options.workerUrl, globalThis.location?.href)
    ) {
      throw new TypeError(
        `Engine.create: workerUrl ${JSON.stringify(String(options.workerUrl))} is not a URL or a path`,
      );
    }
    // A second copy of the engine on the page warns, naming both (CS-1444).
    claimEngineCopy();
    // The probe runs where the engine will; the real device is made once.
    const probes: Probes = {
      webgpu: probeWebgpu,
      webgl2: async () => (await loadWebgl2()).probeWebgl2(),
    };
    const choiceOptions = {
      ...(options.renderer && { renderer: options.renderer }),
      ...(options.strict && { strict: options.strict }),
      ...(options.emulate && { emulate: options.emulate }),
    };
    // The adapter and the device are asked for now, beside the probes, not
    // after them (CS-1712): the choice needs the probe's answer, but the
    // request doesn't, and it is the same request either way (same options,
    // limits and persona clamp). Used if
    // WebGPU is chosen; if not, or if the choice throws, it is destroyed.
    const requested = mayChooseWebgpu(choiceOptions)
      ? WebGpuDevice.request(
          options,
          options.emulate as PersonaName | undefined,
        )
      : undefined;
    // Settled here so an unused request that fails is not unhandled; `open`
    // still sees its rejection where it uses it.
    requested?.catch(() => {});
    const drop = () =>
      void requested?.then(
        (gpu) => gpu.destroy(),
        () => {},
      );
    let choice: DeviceChoice;
    try {
      choice = await chooseDevice(choiceOptions, probes);
    } catch (error) {
      drop();
      throw error;
    }
    if (options.warnings !== false) {
      warnFallback(choice);
    }
    if (choice.renderer !== "webgpu") {
      drop();
    }
    const opened =
      choice.renderer === "webgpu"
        ? await WebGpuDevice.open(
            options,
            choice.emulating as PersonaName | undefined,
            requested,
          )
        : undefined;
    const webgl2 = opened ? undefined : await loadWebgl2();
    const engine = new Engine(
      choice,
      opened,
      webgl2,
      options.maxViews ?? 16,
      options,
    );
    if (options.workerUrl !== undefined) {
      engine.scene.workers.useScript(options.workerUrl);
    }
    engine.curvilinearBudgetMs =
      options.curvilinearBudgetMs ?? CURVILINEAR_BUDGET_MS;
    engine.jobBudgetMs = options.jobBudgetMs ?? JOB_BUDGET_MS;
    // The sky's haze and the warm-up are the WebGPU renderer's: the WebGL 2
    // renderer has no sky yet (CS-42), and no pipelines to warm.
    if (opened) {
      engine.setHaze(
        options.visibility === undefined
          ? 60
          : (options.visibility ?? undefined),
        options.aerosol ?? "continental",
      );
      engine.warmUp();
      engine.orderLaterRound(opened.ctx);
    }
    return engine;
  }

  /**
   * Starts the render context's later round (CS-1711's surface pipelines,
   * CS-1720's kernels) once the content workers answer, so its compiles
   * don't compete with their start, their WebAssembly or the host's own
   * setup after `create`; or `LATER_ROUND_WAIT_MS` after now, for a page
   * whose workers never answer (one with no content). Before then a draw,
   * a pass or a pick that needs one of them starts it at once.
   */
  private orderLaterRound(ctx: RenderContext): void {
    this.stopLaterWait = startAfter(
      (trigger) => {
        ctx.pipelines.startLater();
        this.laterRoundStart({ trigger, at: performance.now() });
      },
      this.scene.workers.answered,
      LATER_ROUND_WAIT_MS,
    );
  }

  private laterRoundStart!: (start: LaterRoundStart) => void;
  /**
   * @internal When the later round started (`performance.now()`), and what
   * started it: a content worker's first message, or the bound (CS-1720).
   * Dyno's first-pixel measurement marks it. Never on WebGL 2, or if the
   * engine is destroyed first.
   */
  readonly laterRoundStarted: Promise<LaterRoundStart> = new Promise(
    (resolve) => (this.laterRoundStart = resolve),
  );

  /** Cancels the later round's wait (`orderLaterRound`), on destroy. */
  private stopLaterWait: (() => void) | undefined;
  /** Wakes the loop once kernels a pick waits for settle (`servePicks`). */
  private readonly wakeForKernels = (): void => this.wake();

  /**
   * Starts the content workers, and renders one 1×1 frame with a single
   * draw. Dawn builds some internals lazily (e.g. its indirect-draw
   * validation pipeline), which otherwise cost the first real frame ~70 ms;
   * submitted here, that work overlaps the app's own loading. Not awaited.
   */
  private warmUp(): void {
    this.scene.workers.warm();
    const world = this.createWorld(EMPTY_WORLD);
    world.addDraw({
      mesh: world.addMesh(createBox()),
      origin: v3.vec3(),
      model: m4.mat4(),
    });
    const target = new OffscreenTarget(1, 1);
    // The warm-up view is the engine's own: its look raises no notices.
    this.warming = true;
    try {
      const view = this.addView({ target, world });
      this.renderFrame();
      this.removeView(view);
    } finally {
      this.warming = false;
    }
    world.dispose();
    target.destroy();
    this.stats.cpuMs = 0;
  }

  /**
   * The stars behind the sky (the night sky), from a star map as 1.x's
   * Tycho map is laid out: six square faces of a cube in the celestial
   * frame (ICRF), +x, −x, +y, −y, +z, −z, sRGB, each star a texel or a
   * small disk. Read out in a worker into points with their brightness and
   * a background (atmosphere/stars.ts), drawn as points. They show as the
   * exposure opens at night, dimmed by the air; null: none. Throws after
   * the engine's `dispose`.
   */
  setStarMap(faces: readonly (string | URL)[] | null): void {
    this.container.live("Engine.setStarMap");
    if (!this.webgpu_) {
      return this.noSky("setStarMap");
    }
    // A star map or a pack still being read is replaced: its load, a child
    // of the engine's, ends, and its answer is dropped (CS-88's note).
    this.starLoad?.abort();
    this.starLoad = null;
    this.packLoad?.abort();
    this.packLoad = null;
    this.starMapFaces = faces;
    if (!faces) {
      this.raster.sky.setStarField(null);
      this.starField = null;
      this.scene.revisions.bump("sky");
      return;
    }
    const urls = faces.map((url) => new URL(url, location.href).href);
    const load = (this.starLoad = new AbortController());
    void this.scene
      .backgroundLoad<StarField>("stars", { urls }, load.signal)
      .then(
        (field) => {
          if (this.starLoad === load && !load.signal.aborted) {
            this.starLoad = null;
            this.raster.sky.setStarField(field);
            this.starField = field;
            this.scene.revisions.bump("sky");
          }
        },
        () => {}, // replaced, destroyed, or unreadable: what is drawn stays
      );
  }

  /** The stars drawn, set again on a replacement device's sky. */
  private starField: StarField | null = null;
  /** A Moon map was set: a replacement device's sky lacks it. */
  private moonMapSet = false;
  private starLoad: AbortController | null = null;
  private packLoad: AbortController | null = null;
  private starMapFaces: readonly (string | URL)[] | null = null;
  private readonly skyPackWarnings = new Set<string>();

  /**
   * The stars and background from a sky data pack (atmosphere/skyPack.ts),
   * given its manifest's URL or its folder's (ending in a slash), or a
   * `DataResourceProvider` that serves the pack's `manifest.json` and its
   * files (CS-808): read on the page (a URL through the engine's
   * `FetchProvider`; its query isn't carried: a pack behind signed URLs
   * comes through a provider), checked in a worker, then uploaded a slice
   * a tick while the stars drawn now stay. Resolves with the manifest, or with undefined if the
   * pack was refused or replaced: it warns once, naming the file and the
   * field, and what is drawn stays. A load replaced by a later call, or cut
   * off by a dispose, resolves with undefined and no warning; a call after
   * the engine's `dispose` rejects, naming the disposed engine. A pack that isn't marked distributable
   * loads here with one warning; builds refuse it. Null goes back to what
   * `setStarMap` last set.
   */
  async setSkyPack(
    url: string | URL | DataResourceProvider | null,
  ): Promise<SkyPackManifest | undefined> {
    this.container.live("Engine.setSkyPack");
    if (!this.webgpu_) {
      this.noSky("setSkyPack");
      return undefined;
    }
    this.packLoad?.abort();
    this.packLoad = null;
    if (url === null) {
      this.setStarMap(this.starMapFaces);
      return undefined;
    }
    const load = (this.packLoad = new AbortController());
    try {
      let provider: DataResourceProvider;
      let manifest = "manifest.json";
      if (isDataResourceProvider(url)) {
        // Behind the seam's name check, whoever wrote it.
        provider = checkedDataProvider(url);
      } else {
        // The manifest's folder, read as kind "asset", as before CS-808.
        const href = new URL(url, location.href);
        if (href.search !== "" || href.hash !== "") {
          this.warnSkyPack(
            "its URL's query or fragment isn't carried to its files (a pack behind signed URLs comes through a provider)",
          );
        }
        href.search = "";
        href.hash = "";
        const path = href.href;
        const folder = path.slice(0, path.lastIndexOf("/") + 1);
        if (!path.endsWith("/")) {
          manifest = decodeURIComponent(path.slice(folder.length));
        }
        provider = checkedDataProvider(
          new HttpDataProvider(folder, { kind: "asset" }),
        );
      }
      const loaded = await this.scene.backgroundLoad<LoadedSkyPack>(
        "skyPack",
        { manifest, dataProvider: provider },
        load.signal,
      );
      if (this.packLoad !== load || load.signal.aborted) {
        return undefined; // replaced
      }
      this.packLoad = null;
      for (const note of loaded.notes) {
        this.warnSkyPack(note);
      }
      if (!loaded.manifest.distributable) {
        this.warnSkyPack(
          `${loaded.manifest.name} is not marked distributable: builds refuse it`,
        );
      }
      this.starLoad?.abort(); // a star map still being read is replaced
      this.starLoad = null;
      this.raster.sky.setStarField(loaded.field);
      this.starField = loaded.field;
      this.scene.revisions.bump("sky");
      return loaded.manifest;
    } catch (error) {
      if (load.signal.aborted || this.scene.loads.signal.aborted) {
        return undefined; // replaced, or the engine was destroyed
      }
      this.warnSkyPack(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  }

  /** The WebGL 2 renderer draws no sky until CS-42: said once, in `errors`. */
  private noSky(what: string): void {
    this.errors_.report(
      "support",
      `${what}: the WebGL 2 renderer draws no sky yet, so it does nothing.`,
    );
  }

  private warnSkyPack(message: string): void {
    if (!this.skyPackWarnings.has(message)) {
      this.skyPackWarnings.add(message);
      console.warn(`[cesium/next] sky pack: ${message}`);
    }
  }

  /**
   * Writes the next slice of a star field that is being uploaded (one a
   * tick, so a large pack never stalls one). While more remains the loop
   * runs again; when it is complete the stars show in a frame of their own.
   */
  private advanceSkyUpload(): void {
    const sky = this.webgpu_?.raster.sky;
    if (!sky?.uploading) {
      return;
    }
    if (sky.advanceUpload()) {
      this.wokenInTick = true;
    } else {
      // Read by this tick's `stateChanged`, which runs after.
      this.scene.revisions.bump("sky");
    }
  }

  /**
   * The Moon's albedo map: equirectangular, longitude 0 (the near side's
   * center) in the middle, north up, sRGB (1.x's `moonSmall.jpg`); only
   * its pattern counts (the disk's brightness follows the Moon's albedo and
   * phase). Null: a uniform disk. `mean`, its mean albedo if known
   * (`MoonMap.mean`), spares reading it back on the page. The image can be
   * closed once this returns.
   */
  setMoonMap(image: ImageBitmap | null, mean?: number): void {
    if (!this.webgpu_) {
      return this.noSky("setMoonMap");
    }
    this.raster.sky.setMoonMap(image, mean);
    this.moonMapSet = image !== null;
    this.scene.revisions.bump("sky");
  }

  /**
   * How far one can see through the Earth's air, km: the haze of its
   * aerosols (the sky, aerial perspective and the sun's light all follow).
   * Default 60 km, a fair, clear day; Bruneton's reference atmosphere (no
   * value) is about 220 km, very clean air.
   */
  get visibility(): number | undefined {
    return this.webgpu_?.raster.sky.atmosphere.visibility;
  }

  set visibility(kilometers: number | undefined) {
    this.setHaze(kilometers, this.aerosol);
  }

  /**
   * What the Earth air's haze is made of (`AEROSOLS`): fine continental
   * particles by default (a bluish haze), urban, maritime or desert dust.
   */
  get aerosol(): AerosolType | undefined {
    return this.webgpu_?.raster.sky.atmosphere.aerosol;
  }

  set aerosol(aerosol: AerosolType | undefined) {
    this.setHaze(this.visibility, aerosol);
  }

  private setHaze(
    kilometers: number | undefined,
    aerosol: AerosolType | undefined,
  ): void {
    if (!this.webgpu_) {
      return this.noSky("setHaze");
    }
    if (kilometers === this.visibility && aerosol === this.aerosol) {
      return;
    }
    this.raster.sky.setHaze(kilometers, aerosol);
    // Every view's environment from the new air.
    for (const entry of this.raster.probes.values()) {
      entry.key.fill(Number.NaN);
    }
    this.scene.revisions.bump("sky");
  }

  /**
   * Image-based lighting environment shared by all worlds and views. After
   * a lost GPU device, the engine makes a new one on the replacement (with
   * the sky `setSky` was last given): a reference kept to the old one is
   * stale then, so read this each time rather than keeping it.
   */
  get environment() {
    return this.ctx.environment;
  }

  /** @internal What the WebGPU device reports; `gpuOf(engine).caps` on the GPU entry. */
  get capabilities() {
    return this.gpu.caps;
  }

  /**
   * What went wrong, each distinct error once with a count: shaders and
   * pipelines that failed (their draws use the engine's), textures
   * destroyed while bound (their draws skipped), frames the GPU rejected
   * (the worlds bound again), uncaptured device errors, and support
   * notices (`"support"`, with `error.notice`).
   *
   * To hear them as they happen: `engine.errors.on("support", (error) =>
   * …)`, for any kind, returning a function that stops listening. The
   * errors already raised stay readable: `errors` is also the list of
   * them, oldest first (`errors.length`, `errors.filter(…)`, `[...errors]`).
   * `on` hears only what is reported after it is called.
   */
  get errors(): EngineErrorLog {
    return this.errors_.all;
  }

  /**
   * Adds an error to `errors` (once with a count, as the engine's own
   * are), for what an application caught, a point set that didn't fit, say.
   */
  reportError(kind: EngineErrorKind, message: string): void {
    this.errors_.report(kind, message);
  }

  /**
   * Hears every error the engine reports, of every kind; returns the
   * unsubscribe. Shorthand for `engine.errors.on(listener)`; to hear one
   * kind, `engine.errors.on(kind, listener)`.
   */
  onError(listener: (error: EngineError) => void): () => void {
    return this.errors_.on(listener);
  }

  /**
   * Fetches and decodes a glTF, GLB or b3dm in a worker. Upload it with
   * `uploadModel`. `headers` go with every request to the model's origin
   * (e.g. ion authorization); a buffer or image on another server gets
   * none of them, unless they are a `Credential`'s that lists its origins.
   */
  loadGltf(
    url: string | URL,
    options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<GltfAsset> {
    return loadGltfFile(this, url, options);
  }

  /**
   * @internal A tile's content decode as a job: at its tile's request
   * priority, canceled with its tile's load, readied for upload in the
   * apply phase (`TilesetHost.decodeContent`, CS-87).
   */
  decodeContent<A>(
    content: ResourceRef,
    options: ContentDecode<A>,
  ): Promise<A> {
    return decodeTileContent(this, content, options);
  }

  /**
   * @internal A tileset JSON's bytes (transferred) parsed and flattened
   * into a tile table by the runtime's 3D Tiles decoder, as a job on the
   * pool's workers; the table is read and checked in the apply phase
   * (CS-1437). The page never parses the JSON.
   */
  decodeTileset(
    json: ArrayBuffer,
    options: TilesetDecode = {},
  ): Promise<TileTable> {
    return decodeTilesetJson(this.scene.workers, json, {
      ...options,
      apply: readTileTable,
    }).promise;
  }

  /**
   * @internal Builds a tile table's tiles within the tick's budget
   * (CS-1437): a first run of rows at once, for at most 1 ms (a small tree
   * is whole then), and the rest in slices of the apply phase, with a
   * floor of 1 ms a phase so a new tileset's tree always progresses; at
   * once while no loop runs.
   */
  async buildTileTree(
    builder: TileTreeBuilder,
    signal?: AbortSignal,
  ): Promise<void> {
    signal?.throwIfAborted();
    if (builder.step(1)) {
      return;
    }
    await this.scene.workers.jobs.slice({
      type: "tileset-tree",
      step: (budgetMs) => ({ done: builder.step(budgetMs) }),
      minMs: 1,
      ...(signal ? { signal } : {}),
    }).promise;
  }

  /**
   * Compiles a custom shader's pipelines ahead of use (content using it
   * otherwise draws with the default until they are ready). Rejects with
   * the compiler's messages, or with the first failing pipeline's error
   * (both are also reported through `errors`). A destroy doesn't settle it
   * by itself: it settles when the pipelines it waits on do, which a
   * destroyed or lost device rejects.
   */
  async compileShader(shader: CustomShader): Promise<void> {
    return compileShader(this, shader);
  }

  /**
   * Every pipeline the engine makes at startup is made: those `Engine.create`
   * waits for, and the rest, which compile after it resolves: the surface
   * pipelines of lines, point sets, instances, patch draws and translucency,
   * and the kernels of ambient occlusion, FXAA, overlays, picks, ray casts,
   * culling by occlusion and the tiles' occlusion queries, point sets, patch
   * draws and translucency. Those start once the content workers answer, or
   * a second after `create`, so this can't resolve sooner. Pipelines made
   * when first used aren't in it: post stages, clipped variants, section
   * caps and custom shaders' (`compileShader` waits for those).
   *
   * It rejects if one fails to compile, at once, with the message of the
   * kind "pipeline" error that names it in `errors` (already there), even
   * one a page never uses: the ambient occlusion kernel, say, on a page
   * that never turns it on. The draws or the feature that need that
   * pipeline stay off; the rest draw on. It rejects too if the device is
   * lost before every pipeline is made, the round started or not. If the
   * engine is destroyed first it rejects with an `AbortError`
   * (`DOMException`): test `error.name === "AbortError"` to tell a destroy
   * from a failure, never the message, and catch it where an effect's cleanup
   * can destroy the engine under an `await`. A promise that settled before
   * the destroy keeps its outcome.
   *
   * It belongs to the render context: a context made again gives a new
   * promise, so read it again rather than keep it. A WebGL 2 engine has
   * nothing to compile after `create`: resolved.
   *
   * Draws wait for their own pipelines, and `whenReady(view)` waits for
   * what a view shows: this settles once the startup pipelines are made
   * (the first round and the later one), for a page that measures only
   * after them, a benchmark, say. Post stages and custom shaders still
   * compile when first used.
   * @experimental
   */
  get pipelinesReady(): Promise<void> {
    return this.webgpu_
      ? this.webgpu_.ctx.pipelines.laterMade()
      : PIPELINES_MADE;
  }

  /**
   * Provisional. Resolves once `view`'s next frames show what its world's
   * draws should: no draw is drawn with a stand-in (the default material
   * while a custom shader's pipelines compile, or white while its textures
   * load), and each patch draw (`World.addBrep`) has been diced and drawn
   * at least once. For a page that keeps its loading indicator up until
   * its first frame is right; call it after adding the draws, and again
   * after changing them (a new shader, a replaced draw). `options.draws`
   * waits for those draws only. The loop runs frames while it waits, also
   * on demand; a disabled view isn't drawn, so nothing is ready until it is
   * enabled (`timeoutMs` ends the wait). It rejects with the signal's reason if aborted, and
   * resolves anyway after `timeoutMs`, reporting an engine error. It
   * rejects with an `AbortError` (`DOMException`) if the engine, the view
   * (`removeView`) or the view's world is destroyed first, or already was:
   * there is no frame left to wait for, and resolving would claim a view
   * ready that isn't. Test `error.name === "AbortError"`, never the message.
   * A destroy leaves nothing of the wait behind: no tick listener, no timer.
   * A draw whose pipeline is still compiling after `Engine.create` is
   * waited for, and so is a feature the view shows whose kernels are (ambient
   * occlusion, FXAA, overlays, translucency); one whose pipeline failed
   * isn't (it is never drawn, and the failure is in `errors`). Culling by
   * occlusion and the tiles' queries aren't waited for: until their kernels
   * are made, a view culls by its frustum alone, which shows what is
   * visible all the same. A capture that must match another bit for bit
   * awaits `pipelinesReady` too. `pipelinesReady` waits for every pipeline.
   */
  whenReady(view: View, options?: WhenReadyOptions): Promise<void> {
    return whenReady(this, view, options);
  }

  /**
   * @internal Whether `view`'s last frame went without a feature whose
   * kernels still compile (CS-1720: ambient occlusion, FXAA, overlays,
   * translucency): not ready (`whenReady`).
   */
  kernelsWaiting(view: View): boolean {
    return (
      (this.webgpu_?.raster.viewFrames.get(view)?.kernelGaps.size ?? 0) > 0
    );
  }

  /**
   * Fetches, decodes and uploads a glTF, GLB or b3dm into `world`: a
   * `ModelResource` to place (`model.place`) and release when done. It is
   * shorthand: through the content-source seam, `engine.open({ url })`
   * opens a glTF or GLB file as content (the `gltf` kind) and `world.add`
   * places it, with its features' stable IDs (CS-556). Its
   * source data is released once uploaded unless `releaseSourceData` is
   * false. Placements hang under the Earth's anchor unless they name
   * another (`PlacementOptions.anchor`) or a parent. It rejects if the
   * request or the decode fails (a content worker that fails included),
   * and with an `AbortError` if `signal` aborts or the engine is destroyed
   * first.
   */
  async loadModel(
    world: World,
    url: string | URL,
    options: ModelResourceOptions & {
      headers?: Record<string, string>;
      signal?: AbortSignal;
    } = {},
  ): Promise<ModelResource> {
    return loadModel(this, world, url, options);
  }

  /**
   * Uploads a parsed glTF asset into `world` (meshes, materials, textures):
   * a `ModelResource` the caller owns, placed with `model.place` and freed
   * once released with no placements left. By default the asset's decoded
   * images are closed once uploaded (`releaseSourceData`). Placements hang
   * under the Earth's anchor unless they name another
   * (`PlacementOptions.anchor`) or a parent.
   */
  uploadModel(
    world: World,
    asset: GltfAsset,
    options: ModelResourceOptions = {},
  ): ModelResource {
    return uploadModelTo(this, world, asset, options);
  }

  /**
   * Loads a 3D Tiles tileset's tree, drawing nothing yet: `World.add` draws
   * it, as often as asked, and streams its tiles. It belongs to the first
   * world it is added to, and until then does no work. It rejects if its
   * tileset JSON can't be fetched or read; in flight at a destroy, it
   * settles by its request's limits (`Engine`).
   */
  async loadTileset(
    url: string | URL,
    options?: TilesetOptions,
  ): Promise<Tileset3D> {
    return loadTileset(this, url, options);
  }

  /**
   * Content sources (CS-847): the kind registry (`registerKind`), the
   * resolvers (`addResolver`) and every open source. Made on first use; its
   * sources update each tick, and the budget is arbitrated after them.
   * @experimental
   */
  get sources(): SourceRuntime {
    if (!this.sources_) {
      if (this.sourcesClosed) {
        throw new Error("Engine.sources: the engine is destroyed.");
      }
      const runtime = engineSources(this, (message) =>
        this.errors_.report("frame", message),
      );
      this.sources_ = runtime;
      this.onTick(() => runtime.tick());
    }
    return this.sources_;
  }
  private sources_: SourceRuntime | undefined;

  /** @internal The source runtime if anything made it, without making one. */
  get openSources(): SourceRuntime | undefined {
    return this.sources_;
  }
  /** `destroy` ran: no runtime is made after it. */
  private sourcesClosed = false;

  /**
   * Resolves `ref` (a plain URL through the URL resolver, or a resolver
   * the host added), picks its kind, opens the source and returns its
   * content, drawing nothing yet: `World.add` places it. It rejects if
   * the reference can't be resolved, no kind accepts it or its source
   * fails to open; in flight at a destroy, it settles by its request's
   * limits (`Engine`).
   * @experimental
   */
  open(ref: AssetRef, options?: OpenOptions): Promise<SourceContent> {
    return this.sources.open(ref, options);
  }

  /** @internal A tileset loaded alone was added to its world. */
  adoptTileset(tileset: Tileset3D): void {
    adoptTileset(this, tileset);
  }

  /**
   * Streams a 3D Tiles tileset into `world`, as `loadTileset` then `World.add`
   * with the default item, which is `tileset.items[0]`: selection runs per
   * view each tick, and content is drawn only in the views that selected it.
   * Its content hangs under the Earth's anchor (`TilesetOptions.anchor` names
   * another), and selection reads each view's camera there. It rejects as
   * `loadTileset` does, and if `world` is destroyed while it loads.
   */
  async addTileset(
    world: World,
    url: string | URL,
    options?: TilesetOptions,
  ): Promise<Tileset3D> {
    return addTileset(this, world, url, options);
  }

  /**
   * Streams terrain into `world`, through the same selection, requests,
   * cache and rendering as 3D Tiles: quantized mesh at `url` (a
   * `layer.json` or its directory, e.g. Cesium World Terrain's ion
   * endpoint, with `options.headers`), or any `TerrainProvider`'s tiles
   * (with its own headers). Selection defaults to 1.x's globe threshold,
   * SSE 2. Under the Earth's anchor unless `options.anchor` names another.
   * It rejects if `layer.json` can't be fetched or read, and if `world` is
   * destroyed while it loads.
   */
  async addTerrain(
    world: World,
    url: string | URL | TerrainProvider,
    options: GlobeOptions = {},
  ): Promise<Globe> {
    return addTerrain(this, world, url, options);
  }

  /**
   * The ellipsoid as a globe without terrain data (1.x's default
   * `EllipsoidTerrainProvider`): flat tiles built in workers, selected,
   * culled and draped with imagery like terrain. Under the Earth's anchor
   * unless `options.anchor` names another.
   */
  addEllipsoid(world: World, options: GlobeOptions = {}): Globe {
    return addEllipsoid(this, world, options);
  }

  /**
   * Takes a tileset out of the engine and destroys it (`Tileset3D.destroy`,
   * which also leaves `tilesets`, so calling `destroy` alone is enough).
   * Its anchor can be removed (`World.removeAnchor`) only after that.
   */
  removeTileset(tileset: Tileset3D): void {
    removeTileset(this, tileset);
  }

  /** Render-target pool usage (transient textures shared by all views). */
  get renderTargetMemory() {
    return this.raster.pool.stats;
  }

  /**
   * @internal The view's camera in its body anchor (`View.anchorCamera(view.
   * bodyAnchor)`; the table's root while the world has none): what the
   * engine shades, culls, clamps and clips the body with, since the
   * shading axes are the body anchor's (plan 5a's call 18). Recomputed
   * each tick and render, and when the camera (`Camera.version`), the
   * placements (`View.anchorRevision`) or the body anchor change. With the body
   * anchor at the identity it equals `view.camera`, bit for bit.
   */
  bodyCamera(view: View): Camera {
    const anchor = view.bodyAnchor;
    const version = view.camera.version;
    const revision = view.anchorRevision;
    const entry = view.slots.getOrMake(BODY_CAMERA, () => ({
      camera: new Camera(),
      version: Number.NaN,
      revision: Number.NaN,
      anchor: undefined,
      tick: Number.NaN,
    }));
    if (
      entry.tick !== this.scene.cameraTick ||
      entry.version !== version ||
      entry.revision !== revision ||
      entry.anchor !== anchor
    ) {
      view.anchorCamera(anchor, entry.camera);
      entry.version = version;
      entry.revision = revision;
      entry.anchor = anchor;
      entry.tick = this.scene.cameraTick;
    }
    return entry.camera;
  }

  /**
   * A float64 test of points in `frame` (default: the view's body anchor,
   * where Earth-fixed content and its queries are) against clips, for the
   * geometry queries' `clips` option (`RayHitOptions.clips`): `clips` is the
   * view's (the default, for picks and snaps), a `ClipSet` or list of them,
   * or `"none"` (for world questions: distance, clearance, line of sight).
   * Each point is routed into each set's own frame at the scene time. Undefined
   * when there is nothing to test.
   */
  clipFilter(
    view: View,
    options: { clips?: ClipsOption; frame?: FrameKey } = {},
  ): ClipFilter | undefined {
    return clipFilter(clipSetsOf(options.clips, view.clipSets(), "view"), {
      resolver: this.cameras.resolver(shownWorld(view)),
      frame: options.frame ?? view.bodyAnchor ?? shownWorld(view).root,
      seconds: this.cameras.clock(shownWorld(view))?.seconds ?? 0,
    });
  }

  /**
   * @internal Reports, once each time it happens, a view whose eye is far
   * below its body's surface under atmosphere lighting (`lightingDepth.ts`).
   * Not the warm-up view, whose camera is at the origin.
   */
  reportDeepLighting(view: View, eye: Vec3): void {
    if (!this.warming) {
      reportDeepLighting(this.errors_, view.viewSlot?.index, view, eye);
    }
  }

  /**
   * @internal Reports, once each time it happens, an anchor whose draws a view hides
   * because its eye is beyond `ANCHOR_EYE_REACH` of it.
   */
  reportFarAnchors(view: View): void {
    const eyes = this.scene.anchorEyes;
    let far = view.slots.get(FAR_ANCHORS);
    for (let slot = 1; slot < eyes.hidden.length; slot++) {
      const anchor = eyes.anchors[slot];
      if (!anchor) {
        continue;
      }
      if (eyes.hidden[slot] === 1) {
        if (!far?.has(anchor)) {
          if (!far) {
            far = new Set();
            view.slots.set(FAR_ANCHORS, far);
          }
          far.add(anchor);
          this.errors_.report(
            "frame",
            `The eye of view ${view.viewSlot?.index ?? "?"} is more than ${ANCHOR_EYE_REACH.toLocaleString("en-US")} m (2^31 m) from the anchor ${anchor.name}: its draws are hidden in that view.`,
          );
        }
      } else {
        far?.delete(anchor);
      }
    }
    if (far) {
      for (const anchor of far) {
        if (eyes.anchors[anchor.slot] !== anchor) {
          far.delete(anchor);
        }
      }
    }
  }

  /** Removes a placed glTF and frees its geometry, materials and textures. */
  /**
   * Heights (meters above the ellipsoid) of the most detailed 3D Tiles
   * content at each longitude and latitude (radians), as 1.x
   * `Scene.sampleHeightMostDetailed`: the tiles under each point are loaded
   * down to the leaves whatever the views show, then ray cast on the GPU
   * down the geodetic normal from 10 km (nearest hit), in `body`'s anchor
   * (default the Earth's), on `body`'s ellipsoid. Tilesets: those given,
   * else the shown collision tilesets of the world under that anchor
   * (`Tileset3D.anchor`); a tileset given under another anchor throws,
   * naming it. Undefined where nothing
   * is hit (a globe given here has none inside its terrain regions
   * that aren't ground, `Globe.terrain.addRegion`). Needs the frame loop running (`start`).
   * It rejects with an `AbortError` if a tileset it samples or the engine
   * is destroyed while their tiles load, and as `World.castRays` does.
   */
  async sampleHeightMostDetailed(
    world: World,
    positions: ReadonlyArray<{ longitude: number; latitude: number }>,
    options: { tilesets?: readonly Tileset3D[]; body?: Body } = {},
  ): Promise<Array<number | undefined>> {
    return sampleHeightMostDetailed(this, world, positions, options);
  }

  /**
   * Makes a world in this engine, which contains it (CS-1049, rule 1):
   * `World.dispose` or `removeWorld` takes it out, and the engine's
   * `dispose` ends it. Throws on a disposed engine.
   */
  createWorld(options?: WorldOptions): World {
    this.container.live("Engine.createWorld");
    const world = this.makeWorld(options);
    // A capacity asked for that this device can't hold is a limit notice;
    // under `strict` it throws, and there is no world.
    if (!this.warming) {
      try {
        reportWorldCapacities(this.notices, world, options);
      } catch (error) {
        world.destroy();
        throw error;
      }
    }
    // Content IDs and this world's item keys take one ordinal rule (CS-847).
    world.identities.reserved = (key) =>
      this.sources_?.reservesItemKey(key, world) ?? false;
    this.worlds.push(world);
    const release = this.container.contain(world, "Engine.createWorld");
    world.takeOut = () => {
      release();
      this.takeOutWorld(world);
    };
    this.wake();
    return world;
  }

  /** A world of this engine's context, not yet contained. */
  private makeWorld(options?: WorldOptions): World {
    // A WebGL 2 engine's worlds hold no content yet (`headlessContext`).
    const world = new World(
      this.webgpu_
        ? this.ctx
        : headlessContext({
            wake: () => this.wake(),
            errors: this.errors_,
            createMirror: (w) => this.device.createWorld(w),
          }),
      options,
      this.container.signal,
    );
    world.owner = this.token;
    return world;
  }

  /**
   * @internal The world a view without a world draws (CS-1405): empty, so
   * only the view's background shows. Made at the first ask, contained by
   * the engine, and in no list of worlds. It holds nothing, so its
   * capacities are the least (`EMPTY_WORLD`), not the defaults.
   */
  emptyWorld(): World {
    // One made on a lost GPU device is made again on the replacement
    // (CS-1645): it holds nothing, so nothing is lost.
    if (
      this.emptyWorld_ !== undefined &&
      !this.emptyWorld_.destroyed &&
      this.webgpu_ !== undefined &&
      this.emptyWorld_.ctx !== this.webgpu_.ctx
    ) {
      this.emptyWorld_.dispose();
    }
    if (this.emptyWorld_ === undefined || this.emptyWorld_.destroyed) {
      const world = this.makeWorld(EMPTY_WORLD);
      const release = this.container.contain(world, "Engine.emptyWorld");
      world.takeOut = release;
      this.emptyWorld_ = world;
    }
    return this.emptyWorld_;
  }
  private emptyWorld_: World | undefined;

  /**
   * @internal The engine's containment (CS-1049, rule 1): its worlds, views
   * and links, and its tilesets not yet in a world, end when it ends,
   * newest first. Its signal is the root of the engine's signal tree.
   */
  readonly container = new Container("engine");
  /**
   * @internal What its worlds' and views' `owner` hold: a token, not the
   * engine, so nothing reaches the engine through them.
   */
  readonly token: object = Object.freeze({});
  /** @internal State other modules keep on the engine (rule 5), cleared when it ends. */
  readonly slots = new NodeSlots();

  /**
   * Removes a world and disposes it (`World.dispose`): what it contains (its
   * tilesets, the content placed in it, its render features) ends with it,
   * then its GPU resources. A view that shows it stays, without a world: it
   * draws only its background until it is given one (CS-1405). Throws for a
   * world of another engine; does nothing for one already disposed.
   */
  removeWorld(world: World): void {
    if (world.owner !== this.token) {
      throw new Error("Engine.removeWorld: the world isn't this engine's.");
    }
    world.dispose();
  }

  /**
   * The engine's side of a world's end (`World.dispose`, after what the
   * world contains has ended): it leaves `worlds`, the content placed in it
   * goes, and what depends on it is ended or detached by a scan of the
   * engine's own children (rule 3).
   */
  private takeOutWorld(world: World): void {
    for (const content of this.sources_?.contents ?? []) {
      if (content.world === world) {
        content.destroy();
      }
    }
    // Views stay (CS-1405): each drops its world, and what it derived from it.
    for (const view of this.views) {
      if (view.showsWorld(world)) {
        view.world = undefined;
      }
    }
    const index = this.worlds.indexOf(world);
    if (index >= 0) {
      this.worlds.splice(index, 1);
    }
    this.cameras.forget(world);
    // The standing queries that name it end, each reported once.
    this.queries.sweep?.();
    // Its placements' animations step no more: their world is gone.
    for (let i = this.animationSteps.length - 1; i >= 0; i--) {
      if (this.animationSteps[i]!.world === world) {
        this.animationSteps.splice(i, 1);
        this.animationStepsChanged = true;
      }
    }
    this.wake();
  }

  /**
   * Adds a view of a world. Throws at `EngineOptions.maxViews` views (default
   * 16, and never more than 32). Each view gets a number from 0 to 31: the
   * one a removed view freed last, else the lowest never used (see `viewBit`).
   */
  addView(options: ViewOptions): View {
    this.container.live("Engine.addView");
    if (options.world.destroyed) {
      throw new Error("Engine.addView: the world is disposed.");
    }
    if (
      options.world.owner !== undefined &&
      options.world.owner !== this.token
    ) {
      throw new Error(
        "Engine.addView: the world is another engine's; a view shows a world of its own engine.",
      );
    }
    if (this.views.length >= this.maxViews) {
      throw new Error(`At most ${this.maxViews} views are supported.`);
    }
    if (this.freeViewIds.length === 0) {
      throw new Error("At most 32 views can have view masks.");
    }
    const view = new View(options);
    const atmosphere = view.body.atmosphere;
    // The WebGL 2 renderer builds its own atmosphere with the sky (CS-42).
    const sky = this.webgpu_?.raster.sky;
    if (atmosphere && sky && atmosphere !== sky.atmosphere.parameters) {
      // Per-body atmospheres follow with per-body frames (docs/design/bodies-frames-and-engineering-coordinates.md).
      throw new Error(
        `Only the Earth's atmosphere is built so far (view body ${view.body.name}).`,
      );
    }
    // The sun is the Earth's for any body but the Earth and the Moon (the
    // Moon is at the Earth's distance from the sun): say so once per view.
    if (!this.warming && view.body !== EARTH && view.body !== MOON) {
      const notice: Notice = {
        kind: "limited",
        feature: "light",
        asked: `${view.body.name}'s sun`,
        given: "the Earth's sun, a placeholder",
        rule: "body.placeholderSun",
        reason: `the sun's direction is the Earth's, in Earth-fixed axes, and its strength is the Earth's distance's, because ${view.body.name} has no reference frame in the frame tree yet`,
        accuracy:
          "the sun's strength is the Earth's distance's, not the body's (CS-202 turns the direction into the body's axes; CS-1339 sets the strength by distance and removes this notice)",
      };
      this.errors_.report("support", noticeMessage(notice), { notice });
    }
    // Its look on this device: under `strict` a notice that warns throws
    // here, before the view is added.
    const resolver = new ViewProfile(
      () => this.device.facts,
      `view ${++this.profiledViews}`,
    );
    if (!this.warming) {
      resolver.check(view, view.profileContext(), this.notices);
    }
    view.profile = {
      resolver,
      support: () => this.renderers.get(view)?.support,
    };
    const id = this.takeViewId();
    view.viewSlot = { index: id, generation: this.viewGenerations[id]! };
    view.owner = this.token;
    view.emptyWorld = () => this.emptyWorld();
    view.reportEnd = (error) =>
      this.errors_.report(
        "resource",
        `View.dispose: something the view contains threw as it ended: ${error instanceof Error ? error.message : String(error)}`,
      );
    const release = this.container.contain(view, "Engine.addView");
    view.takeOut = () => {
      release();
      this.takeOutView(view);
    };
    this.views.push(view);
    // It holds its target from now until it is removed (the target pool).
    this.webgpu_?.raster.acquireTarget(view);
    this.pickService.attach(view);
    if (!this.webgpu_) {
      // The WebGL 2 renderer reads no HDR image back (CS-1469): said at once.
      view.hdrReads.close(
        () =>
          new Error(
            "View.readHdr: the WebGL 2 renderer has no HDR readback; it reads on WebGPU",
          ),
      );
    }
    this.renderers.set(view, this.device.createRenderer(view));
    view.renderRoot = () => this.cameras.root(view);
    this.watchView(view);
    this.wake();
    return view;
  }

  /**
   * The view's bit in draw-record view masks (`World.setViewMask`): the mask
   * value `1 << n` (an unsigned 32-bit integer, so 1, 2, 4, 8, and 2 ** 31
   * for n = 31), not the view's number `n`. Combine views with `|`, and test
   * with `(mask & bit) !== 0`. Stable for the view's lifetime; a removed
   * view's number (and so its bit) goes to a view added later, so don't
   * keep a bit across `removeView`. The number `n` is also the key of
   * `TilesetStats.selected`: `31 - Math.clz32(bit)`. For a view that isn't
   * in this engine (never added, or removed) it answers 0, no view's bit. A
   * removed view's number is cleared from every mask in the engine's worlds
   * before another view takes it (CS-1511), except a mask of every view;
   * a bit a host kept is still the host's to drop.
   */
  viewBit(view: View): number {
    const slot = view.viewSlot;
    return view.owner === this.token && slot !== undefined
      ? (1 << slot.index) >>> 0
      : 0;
  }

  /**
   * @internal Calls `end` when `removeView(view)` runs, before the tick
   * that would notice it (`whenReady`, CS-1723). Returns its release.
   */
  onViewRemoved(view: View, end: () => void): () => void {
    if (view.disposed) {
      end();
      return () => {};
    }
    return view.container.contain({ dispose: end }, "Engine.onViewRemoved");
  }

  /**
   * Removes a view and disposes it (`View.dispose`): its waits end, the
   * links on it end, and its number goes free. Its world stays. Throws for
   * a view of another engine; does nothing for one already disposed.
   */
  removeView(view: View): void {
    if (view.owner !== this.token) {
      throw new Error("Engine.removeView: the view isn't this engine's.");
    }
    view.dispose();
  }

  /** The engine's side of a view's end (`View.dispose`, after its waits have ended). */
  private takeOutView(view: View): void {
    // Its picks settle now, and every pick on it after (CS-1501).
    this.pickService.detach(view);
    // Its HDR reads too (CS-1469): `close` rejects them with an AbortError
    // at removal or destroy, those already copied included; their later
    // settle, when the mapping ends, does nothing.
    endHdrReads(view, () => ended("View.readHdr: the view was removed"));
    if (view.world !== undefined) {
      view.releaseParameters();
    }
    view.slots.get(UNWATCH)?.();
    view.slots.delete(UNWATCH);
    view.slots.delete(VIEW_KEY);
    view.slots.delete(OVERLAY_KEY);
    view.wake = undefined;
    view.renderRoot = undefined;
    view.releaseStages();
    view.profile = undefined;
    this.renderers.get(view)?.destroy();
    this.renderers.delete(view);
    // It lets go of its target: the last view on it ends its shared state.
    this.webgpu_?.raster.releaseTarget(view);
    const index = this.views.indexOf(view);
    if (index >= 0) {
      this.views.splice(index, 1);
    }
    // The standing queries that name it end, each reported once.
    this.queries.sweep?.();
    // Its links depend on it: they end with it (rule 3).
    for (const link of this.links.filter(
      (l) => l.source === view || l.target === view,
    )) {
      link.dispose();
    }
    const slot = view.viewSlot;
    if (slot !== undefined) {
      view.viewSlot = undefined;
      // A handle to the number made before stops resolving.
      this.viewGenerations[slot.index] = (slot.generation + 1) >>> 0;
      this.freeViewIds.push(slot.index);
    }
    this.wake();
  }

  /**
   * Wakes the loop for the view's changes: its camera (`Camera.version`),
   * its fingerprinted state and picks (`View.wake`), and its canvas
   * resizing (its CSS size or the device pixel ratio).
   */
  private watchView(view: View): void {
    const wake = () => this.wake();
    view.wake = wake;
    const unwatch = view.camera.watch(wake);
    const canvas = view.target instanceof CanvasTarget && view.target.canvas;
    let resize: ResizeObserver | undefined;
    if (
      canvas &&
      "clientWidth" in canvas &&
      typeof ResizeObserver !== "undefined"
    ) {
      resize = new ResizeObserver(wake);
      try {
        // Also a moved window's new pixel ratio (not in Safari).
        resize.observe(canvas, { box: "device-pixel-content-box" });
      } catch {
        resize.observe(canvas);
      }
    }
    const unwatchTarget =
      view.target instanceof CanvasTarget ? view.target.watch(wake) : undefined;
    view.slots.set(UNWATCH, () => {
      unwatch();
      unwatchTarget?.();
      resize?.disconnect();
    });
  }

  /**
   * Links two views of this engine. The engine contains the link: it ends
   * with either view (`removeView`), with `unlink` or `ViewLink.dispose`,
   * and with the engine. Throws on a disposed engine, and for a view that
   * isn't this engine's or was removed.
   */
  link(source: View, target: View, options: ViewLinkOptions): ViewLink {
    this.container.live("Engine.link");
    for (const view of [source, target]) {
      if (view.owner !== this.token || view.disposed) {
        throw new Error(
          "Engine.link: the view isn't in this engine (removed, or another engine's).",
        );
      }
    }
    const link = new ViewLink(source, target, options);
    const release = this.container.contain(link, "Engine.link");
    link.takeOut = () => {
      release();
      const index = this.links.indexOf(link);
      if (index >= 0) {
        this.links.splice(index, 1);
      }
      this.wake();
    };
    this.links.push(link);
    this.wake();
    return link;
  }

  /** Ends a link (`ViewLink.dispose`). */
  unlink(link: ViewLink): void {
    link.dispose();
  }

  /**
   * GPU bytes of content (geometry and textures) all tilesets may upload
   * per frame together. Uploads share the queue with rendering: a fixed
   * count per tileset let several streaming tilesets stall frames, and a
   * fixed small budget slowed a single big one (Google 3D Tiles settled
   * 2.2× later at 2 MiB). So the budget adapts, as request windows do: it
   * grows while frames arrive on time and the budget was used up, and
   * halves when a frame arrives late. At least one upload happens per
   * frame, so loading never stops. The budget is per 60 Hz frame: a faster
   * loop gets its share by time (vsync off at 500+ frames a second tried
   * gigabytes a second, and the GPU's backlog blocked the main thread for
   * 100 to 300 ms in getCurrentTexture and writeBuffer, r38).
   */
  uploadBytesPerFrame = 2 * 1024 * 1024;
  /** Bounds of the adaptive upload budget, bytes per frame. */
  minimumUploadBytesPerFrame = 512 * 1024;
  maximumUploadBytesPerFrame = 32 * 1024 * 1024;
  /** Main-thread time per frame for building tile trees, all tilesets. */
  treeBuildMsPerFrame = 4;
  /**
   * Tile selection (`Budgeted`, the globe's too) reads what each view's own
   * drawn depth hides: a tile whose box has been hidden for two results in a
   * row stops refining and requesting children, and stays drawn. On by
   * default ("on"); "off" for parity runs. A view can override it
   * (`View.occlusionFeedback`); room is left for an "auto" value. The benchmarks record its version
   * (`OCCLUSION_FEEDBACK_VERSION`).
   */
  get occlusionFeedback(): OcclusionSwitch {
    return this.occlusionFeedback_;
  }
  set occlusionFeedback(value: OcclusionSwitch) {
    if (value === this.occlusionFeedback_) {
      return;
    }
    this.occlusionFeedback_ = value;
    this.scene.revisions.bump("settings");
  }
  private occlusionFeedback_: OcclusionSwitch = "on";
  /**
   * Each view skips the opaque draws its own drawn depth hides, in two
   * phases so that nothing pops in (render/view/occlusionCull.ts): the draws
   * the view's last depth hid are left out of a first depth pass, then tested
   * against a pyramid of that depth, and the ones it doesn't hide are drawn in
   * the same tick. Translucent draws, lines, points, billboards, patch draws
   * and custom shaders' draws are never culled, and nothing translucent hides
   * anything. Views with clips or "direct" submission don't cull, nor an
   * engine whose opaque shader is overridden (it has no depth prepass). On
   * by default ("on"); "off" culls by the frustum alone. A
   * view can override it (`View.occlusionCulling`); room is left for an
   * "auto" value. Independent of `occlusionFeedback`, which acts on tile
   * selection; both read the view's one pyramid.
   */
  get occlusionCulling(): OcclusionSwitch {
    return this.occlusionCulling_;
  }
  set occlusionCulling(value: OcclusionSwitch) {
    if (value === this.occlusionCulling_) {
      return;
    }
    this.occlusionCulling_ = value;
    this.scene.revisions.bump("settings");
  }
  private occlusionCulling_: OcclusionSwitch = "on";

  /**
   * Asks the loop (`start`) for a tick: on demand it sleeps once nothing
   * changes, requesting no animation frames, until something wakes it.
   * The tick runs the tick listeners (`onTick`, `onAfterTick`) and renders
   * only what changed: a wake never draws by itself. Everything the engine
   * draws wakes it when it changes (see `renderMode`); this is for an
   * application's own work in the engine's ticks (labels placed in
   * `onAfterTick`, work sliced across `onTick`), for a camera's vectors
   * written in place (fingerprinted) without `version++`, and after an
   * overlay or a view's overlay list changes (`Overlay`, deprecated).
   */
  wake(): void {
    if (!this.running) {
      return;
    }
    if (this.ticking) {
      // Inside the frame: its end decides (`needsTicks`).
      this.wokenInTick = true;
      return;
    }
    this.reasons |= REASON_WAKE;
    this.schedule();
  }

  /**
   * Calls `listener` at the start of each frame of the loop (`start`) with
   * the frame's timestamp, before the engine looks for changes: what it
   * moves renders in the same frame (wakes from it are not needed, and are
   * ignored; a wake raised later in the tick runs the next frame). While a
   * listener returns true (it is still changing
   * something: a clock playing, an animation), the loop keeps going;
   * returning false lets it sleep until a wake. Returns the remover.
   *
   * The engine's frame has no fixed place among an application's own
   * `requestAnimationFrame` callbacks (it asks for a frame when woken): work
   * that must come before or after the engine renders belongs here or in
   * `onAfterTick`.
   */
  onTick(listener: (now: number) => boolean): () => void {
    this.tickListeners.push(listener);
    this.listenerAdded ||= this.ticking;
    this.wake();
    return () => {
      const i = this.tickListeners.indexOf(listener);
      if (i >= 0) {
        this.tickListeners.splice(i, 1);
      }
    };
  }

  /**
   * Calls `listener` at the end of each frame of the loop, after the engine
   * rendered what changed: for what is placed against what the canvas now
   * shows (DOM labels over the scene). A change it makes to the scene
   * wakes the loop for the next frame. It doesn't keep the loop going by
   * itself; it runs whenever the loop does. Returns the remover.
   */
  onAfterTick(listener: (now: number) => void): () => void {
    this.afterTickListeners.push(listener);
    this.listenerAdded ||= this.ticking;
    this.wake();
    return () => {
      const i = this.afterTickListeners.indexOf(listener);
      if (i >= 0) {
        this.afterTickListeners.splice(i, 1);
      }
    };
  }

  /**
   * A height capture: `world`'s ground (draws not marked `ground: false`)
   * seen straight down over a square around `origin` (`halfExtent` meters
   * each way in its east-north-up frame), its depth from `top` down to
   * `bottom` (meters along up) in a `size`² depth texture, drawn each frame
   * by the first view of the world (with what it selected). Height at a
   * texel: bottom + depth × (top − bottom); depth 0: no ground. For
   * clamping many things on the GPU (tracks). `origin` is in `anchor`'s
   * coordinates (default the Earth's: Earth-fixed), and its east, north
   * and up are its body's ellipsoid's there (WGS84 on the Earth).
   */
  addHeightCapture(
    world: World,
    options: {
      origin: Vec3;
      halfExtent: number;
      top?: number;
      bottom?: number;
      size?: number;
      anchor?: AnchorHandle;
    },
  ): HeightCapture {
    return addHeightCapture(this, world, options);
  }

  removeHeightCapture(capture: HeightCapture): void {
    removeHeightCapture(this, capture);
  }

  /**
   * Seconds since the engine started, in float64, only ever counting up. It
   * is the default clock of the state the engine keeps against a time: a
   * `PointSource`'s samples (its `clock` option replaces it), the sources'
   * `wallSeconds`. Not the views' `time` the shaders and the style language
   * read (`fsInput.time`, `vsInput.time`, `${view.time}`: `EngineScene.styleTime`):
   * that one is rebased about once an hour, so it stays small enough for
   * float32, and drops by a whole number of hours (3,600 s each) then
   * (`TransitionClock`).
   */
  get time(): number {
    return (performance.now() - this.scene.startTime) / 1000;
  }

  /**
   * Runs the frame loop with requestAnimationFrame until `stop()`. On
   * demand it requests frames only while something changes (`wake`).
   */
  start(): void {
    // Once: several viewers may share the engine, each starting it.
    if (this.running) {
      return;
    }
    this.running = true;
    // Finished jobs now wait for the loop's apply phase.
    const jobs = this.scene.workers.jobs;
    jobs.onReady ??= () => this.wake();
    jobs.phased = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.running && !this.scheduled) {
      this.scheduled = true;
      this.frameHandle = requestAnimationFrame(this.loop);
    }
  }

  /**
   * One frame of the loop, in a fixed order whatever woke it: the jobs'
   * apply phase, the tick listeners (`onTick`), the engine's tick (it
   * renders what changed), the after-tick listeners (`onAfterTick`), then
   * whether to ask for the next frame. A listener's or the tick's error is reported (`errors`) and the
   * frame goes on; after a failed tick the loop waits for the next wake
   * rather than failing every frame.
   */
  private readonly loop = (now: number): void => {
    this.scheduled = false;
    if (!this.running) {
      return;
    }
    this.stats.tick++;
    this.stats.tickReasons = this.reasons;
    this.reasons = 0;
    let busy = false;
    let failed = false;
    // The apply phase (docs/design/job-system.md): finished jobs' main-thread
    // steps, most urgent first, within the budget. First, so what they hand
    // on (content for the upload queue, a terrain tile's availability) is
    // there for this tick's selection and uploads: a result that arrived
    // since the last tick is uploaded in this one (CS-87). Inside the
    // tick: a wake its steps raise is this tick's own.
    this.ticking = true;
    this.listenerAdded = false;
    try {
      const jobs = this.scene.workers.jobs;
      jobs.apply(this.jobBudgetMs);
      Object.assign(this.stats.jobs, jobs.stats);
    } catch (error) {
      this.reportLoopError("the jobs' apply phase", error);
    }
    try {
      // Copies: a listener may remove itself.
      for (const listener of this.tickListeners.slice()) {
        try {
          busy = listener(now) || busy;
        } catch (error) {
          this.reportLoopError("a tick listener", error);
        }
      }
      // Models' animations at the clock the listeners moved, before the
      // camera layer, so a rig that follows a part sees it posed.
      this.stepAnimations();
      // The camera layer after the listeners (they may move the clock or a
      // rig's node), before change detection: its placements render in
      // this tick, and it keeps the loop awake while they move.
      try {
        busy = this.cameras.update() || busy;
      } catch (error) {
        this.reportLoopError("the camera layer", error);
      }
      // The curvilinear map fits after the placements (they carry the routes), before
      // change detection: what they finish draws in this tick.
      try {
        busy = this.curvilinearTick(this.curvilinearBudgetMs) || busy;
      } catch (error) {
        this.reportLoopError("the curvilinear map fits", error);
      }
      // Each view's placements, checked against its world (a removed
      // anchor, another world: `View.anchorRevision`), so the wake that
      // finding raises is this tick's own, like the listeners'.
      for (const view of this.views) {
        void view.anchorRevision;
      }
      // Body cameras are computed afresh from here (`bodyCamera`).
      this.scene.cameraTick++;
      // What the listeners changed renders in this tick: their wakes are
      // not needed. A listener they added runs from the next frame.
      this.wokenInTick = this.listenerAdded;
      if (!this.running) {
        return; // stopped (or destroyed) by a listener
      }
      try {
        this.tick();
      } catch (error) {
        failed = true;
        this.reportLoopError("the tick", error);
      }
    } finally {
      this.ticking = false;
    }
    // Wakes from here on ask for the next frame.
    for (const listener of this.afterTickListeners.slice()) {
      try {
        listener(now);
      } catch (error) {
        this.reportLoopError("an after-tick listener", error);
      }
    }
    if (!this.running || failed) {
      return;
    }
    if (busy || this.renderMode_ === "continuous" || this.needsTicks()) {
      this.reasons |= busy ? REASON_ANIMATION : 0;
      this.reasons |= this.renderMode_ === "continuous" ? REASON_CONTINUOUS : 0;
      this.schedule();
    } else {
      this.stats.idle = true; // asleep: nothing more to render
    }
  };

  /**
   * Steps each world's curvilinear map context (`WorldCurvilinearMaps.frame`): the routes of the
   * anchors each of its views placed across a curvilinear edge, to that view's
   * render root. True while fits are pending.
   */
  private curvilinearTick(budgetMs: number): boolean {
    let busy = false;
    const report = (message: string) => this.errors_.report("frame", message);
    for (let w = 0; w < this.worlds.length; w++) {
      const world = this.worlds[w]!;
      const worldViews = this.views.filter((view) => view.world === world);
      // A curvilinear clip's field on the world's draws, for the views' curvilinear sets.
      const demands = worldViews
        .map((view) => curvilinearClipSets(this, view))
        .filter((sets) => sets.length > 0);
      if (demands.length > 0 || world.curvilinearMaps.curvilinearClips.active) {
        busy =
          world.curvilinearMaps.curvilinearClips.frame(
            {
              resolver: this.cameras.resolver(world),
              seconds: this.cameras.clock(world)?.seconds ?? 0,
              demands,
            },
            budgetMs,
            report,
          ) || busy;
      }
      if (
        worldViews.length === 0 &&
        !world.curvilinearMaps.active &&
        world.curvilinearMaps.size === 0
      ) {
        continue;
      }
      busy =
        world.curvilinearMaps.frame(
          worldViews.map((view) => ({
            id: view.viewSlot!.index,
            routes: view.anchorRoutes(),
          })),
          budgetMs,
          report,
        ) || busy;
    }
    return busy;
  }

  /**
   * The world a query's rays are in, and the views whose drawn content
   * they meet (undefined: any view). Throws for an anchor of another world
   * or one removed, or for no view nor anchor among several worlds.
   */
  private queryRoute(query: RayQuery): {
    world: World;
    viewMask: number | undefined;
  } {
    const { view, anchor } = query;
    let world: World | undefined;
    if (query.frame !== undefined && query.world === undefined) {
      throw new Error(
        "queries: a query with a reference frame names its world (RayQuery.world).",
      );
    }
    if (view) {
      world = view.world;
    } else if (query.world) {
      world = query.world;
    } else if (anchor) {
      world = this.worlds.find((w) => w.anchorOf(anchor) === anchor);
    } else if (this.worlds.length === 1) {
      world = this.worlds[0];
    }
    if (!world) {
      throw new Error(
        anchor
          ? `queries: ${anchor.name} is not an anchor of any world of this engine.`
          : `queries: name a view or an anchor: the engine has ${this.worlds.length} worlds.`,
      );
    }
    if (anchor && world.anchorOf(anchor) !== anchor) {
      throw new Error(
        `queries: ${anchor.name} is not an anchor of the view's world.`,
      );
    }
    return { world, viewMask: view ? this.viewBit(view) : undefined };
  }

  /** The clips a query applies (`RayQuery.clips`): the option, and the default (the view's for a query with a view, else none). */
  private queryClipsOption(query: RayQuery): ClipsOption {
    const option = query.clips ?? (query.view ? "view" : "none");
    if (option === "view" && !query.view) {
      throw new Error(
        'queries: clips "view" needs the query\'s view (RayQuery.view).',
      );
    }
    return option;
  }

  /**
   * A float64 test of points in `frame` (default: the query's anchor, else
   * the world's root) against the clips the query applies, or undefined for
   * none. Throws for `clips: "view"` without a view.
   */
  private queryClips(
    query: RayQuery,
    frame?: FrameKey,
  ): ClipFilter | undefined {
    const option = this.queryClipsOption(query);
    if (option === "none") {
      return undefined;
    }
    const { world } = this.queryRoute(query);
    return clipFilter(clipSetsOf(option, query.view?.clipSets(), "view"), {
      resolver: this.cameras.resolver(world),
      frame: frame ?? query.anchor ?? world.root,
      seconds: query.seconds,
    });
  }

  /** What the clips of a query are, to tell which queries may share a cast: their sets, and the time they are routed at. */
  private queryClipsKey(query: RayQuery): string {
    const option = this.queryClipsOption(query);
    const { world } = this.queryRoute(query);
    const sets =
      option === "view"
        ? `view${query.view ? this.viewBit(query.view) : ""}:${query.view?.clipMask ?? 0}`
        : (Array.isArray(option) ? option : [option as ClipSet])
            .map((set) => this.clipSetId(set))
            .join(",");
    return `${sets}@${world.clipsRevision}@${query.seconds}`;
  }

  private readonly clipSetIds = new WeakMap<ClipSet, number>();
  private clipSetCount = 0;
  private clipSetId(set: ClipSet): number {
    let id = this.clipSetIds.get(set);
    if (id === undefined) {
      id = ++this.clipSetCount;
      this.clipSetIds.set(set, id);
    }
    return id;
  }

  private reportLoopError(where: string, error: unknown): void {
    this.errors_.report(
      "frame",
      `${where} threw: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  /**
   * On demand, what still needs the next tick after this one: content loading or settling
   * (`Tileset3D.needsFrames`; loads in flight wake the loop as they end),
   * clamping, picks waiting to be served, or a wake raised during the
   * tick. Anything else changes by a wake.
   */
  private needsTicks(): boolean {
    if (this.wokenInTick) {
      this.reasons |= REASON_WAKE;
      return true; // woken during the tick, perhaps after it read the change
    }
    const views = this.views;
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      if (this.pickService.wants(view)) {
        this.reasons |= REASON_PICK;
        return true;
      }
      if (view.enabled && hdrReadsWaiting(view)) {
        // Like a pick: a waiting read renders the view's next frame.
        this.reasons |= REASON_PICK;
        return true;
      }
    }
    const tilesets = this.tilesets;
    for (let i = 0; i < tilesets.length; i++) {
      if (tilesets[i]!.needsFrames) {
        this.reasons |= REASON_LOADING;
        return true;
      }
    }
    if (this.clamping.busy) {
      this.reasons |= REASON_LOADING;
      return true;
    }
    for (let i = 0; i < tilesets.length; i++) {
      if (tilesets[i]!.transitioning) {
        this.reasons |= REASON_TRANSITION;
        return true;
      }
    }
    if (this.scene.workers.jobs.waiting > 0) {
      this.reasons |= REASON_JOBS;
      return true;
    }
    return false;
  }

  private tick(): void {
    this.checkLooks();
    this.checkLimits();
    this.advanceSkyUpload();
    if (this.renderMode === "continuous") {
      this.renderFrame();
      return;
    }
    const links = this.links;
    // A link's camera write is this tick's own (seen below), not a change
    // to come: it doesn't run the next frame.
    const woken = this.wokenInTick;
    for (let i = 0; i < links.length; i++) {
      links[i]!.evaluate();
    }
    this.wokenInTick = woken;
    // Which targets need a frame. A canvas gets a fresh texture each frame,
    // so a target redraws all its views when any of them changed; targets
    // with none changed are skipped and keep their last image.
    // A custom shader's uniform or texture changed: everything may show it.
    const uniforms = this.webgpu_?.ctx.shaderBindings.flush() ?? false;
    const globalMoved = this.globalChanged();
    const stateMoved = this.stateChanged();
    // A tile transitioning changes the image with the clock alone.
    const transitioning = this.tilesets.some(
      (tileset) => tileset.transitioning,
    );
    const all = globalMoved || stateMoved || uniforms || transitioning;
    const why = this.stats;
    why.tickReasons |= transitioning ? REASON_TRANSITION : 0;
    why.tickReasons |= globalMoved ? REASON_GLOBAL : 0;
    why.tickReasons |= stateMoved ? REASON_STATE : 0;
    why.tickReasons |= uniforms ? REASON_UNIFORMS : 0;
    const dirty = this.dirtyTargets;
    // The views drawn because something of theirs changed: a mask of view
    // bits (`viewBit`).
    let dirtyViews = 0;
    dirty.clear();
    let moved = false;
    const views = this.views;
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      if (!view.enabled) {
        continue;
      }
      const changed = this.viewChanged(view);
      moved ||= changed;
      why.tickReasons |= changed ? REASON_CAMERA : 0;
      const picks =
        this.pickService.wants(view) && !this.renderers.get(view)?.rendered;
      why.tickReasons |= picks ? REASON_PICK : 0;
      // A `readHdr` reads the view's next render: it renders one (CS-1469).
      const reads = hdrReadsWaiting(view);
      why.tickReasons |= reads ? REASON_PICK : 0;
      // A pick renders a frame only when the view has no last frame to
      // read it from (`RenderDevice.encodePicks`, then `render`).
      if (all || changed || picks || reads) {
        dirty.add(view.target);
        dirtyViews |= this.viewBit(view);
      }
    }
    // Selection runs when a camera moved or content streams; a frame then
    // renders only for the views that can see what changed.
    updateTilesets(this, (tileset) => {
      const streaming = tileset.active;
      why.tickReasons |= streaming ? REASON_TILES : 0;
      return all || moved || streaming;
    });
    // Tiles just placed are fitted before they draw (held hidden until then).
    if (this.curvilinearTick(this.curvilinearBudgetMs)) {
      this.wake();
    }
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      if (
        view.enabled &&
        (shownWorld(view).changedViews & this.viewBit(view)) !== 0
      ) {
        why.tickReasons |= REASON_WORLD;
        dirty.add(view.target);
        dirtyViews |= this.viewBit(view);
      }
    }
    // Each view's picks go to the device's one seam call; a pick on a view
    // that draws is encoded in its frame, one on any other from its last
    // image, both by the `render` below, in its one submission.
    const served = this.servePicks();
    if (dirty.size === 0 && served === 0) {
      for (let i = 0; i < this.worlds.length; i++) {
        this.worlds[i]!.changedViews = 0; // seen by no view
      }
      this.stats.idle = true;
      return;
    }
    this.device.render({
      tilesetsUpdated: true,
      targets: dirty,
      views: dirtyViews,
    });
  }

  /**
   * Resolves each view's look again where its options, size, camera height
   * band or device changed, and reports the notices that are new
   * (`ViewProfile.check`). Under `strict` one that warns throws.
   */
  private checkLooks(): void {
    if (this.warming) {
      return;
    }
    const views = this.views;
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      view.profile?.resolver.check(view, view.profileContext(), this.notices);
    }
  }

  /**
   * Reports the hard limits that started binding since the last tick (a
   * tileset's raised screen-space error or caster scale, a world's imagery
   * slices; scene/engineLimits.ts). Under `strict` one throws.
   */
  private checkLimits(): void {
    if (!this.warming) {
      reportLimits(this.notices, this.tilesets, this.worlds);
    }
  }

  /**
   * The sky's inputs (the sun, the stars' turn, the Moon) or the set of
   * enabled views changed (affects every view).
   */
  private globalChanged(): boolean {
    const k = this.globalKey;
    let enabled = 0;
    for (let i = 0; i < this.views.length; i++) {
      enabled += this.views[i]!.enabled ? 1 << (i % 30) : 0;
    }
    const s = this.scratchGlobal;
    let n = 0;
    for (let i = 0; i < 3; i++) {
      s[n++] = this.sun_[i]!;
    }
    for (let i = 0; i < 9; i++) {
      s[n++] = this.icrf_[i]!;
    }
    s[n++] = this.moonShown_ ? 1 : 0;
    for (let i = 0; i < 3; i++) {
      s[n++] = this.moonShown_ ? this.moon_[i]! : 0;
    }
    s[n++] = this.moonAxesGiven_ ? 1 : 0;
    for (let i = 0; i < 6; i++) {
      s[n++] = this.moonAxesGiven_ ? this.moonAxes_[i]! : 0;
    }
    s[n++] = this.views.length;
    s[n++] = enabled;
    return copyChanged(k, s, n);
  }

  /** Engine-wide state moved since the last tick looked (`Revisions`). */
  private stateChanged(): boolean {
    const values = this.scene.revisions.values;
    return copyChanged(this.stateKey, values, values.length);
  }

  /**
   * Fingerprints what one view's image depends on outside its world: target
   * size, viewport, camera, exposure, clear color, encoding, lighting and
   * world, and its overlays' fields (`overlaysChanged`). Compares with its
   * last rendered frame and keeps the new one. Allocation-free after a
   * view's first frame, while its overlay list doesn't grow.
   */
  private viewChanged(view: View): boolean {
    const key = view.slots.getOrMake(VIEW_KEY, () =>
      new Float64Array(VIEW_KEY_LENGTH).fill(Number.NaN),
    );
    const lines = view.slots.getOrMake(OVERLAY_KEY, (): OverlayKey => ({
      values: [],
      arrays: [],
    }));
    const s = this.scratchKey;
    const own = copyChanged(key, s, this.viewKey(view));
    // Both run: each keeps what it read.
    const overlays = overlaysChanged(lines, view.overlays);
    return own || overlays;
  }

  /**
   * Writes a view's fingerprint into `scratchKey` (`viewChanged`) and
   * returns how many values it wrote: `VIEW_KEY_LENGTH`, which a test
   * holds it to (a value past the end is silently dropped).
   */
  private viewKey(view: View): number {
    const s = this.scratchKey;
    let n = 0;
    const target = view.target;
    if (target instanceof CanvasTarget && "clientWidth" in target.canvas) {
      const dpr = target.pixelRatio;
      s[n++] = target.canvas.clientWidth * dpr;
      s[n++] = target.canvas.clientHeight * dpr;
    } else {
      s[n++] = target.width;
      s[n++] = target.height;
    }
    const vp = view.viewport;
    s[n++] = vp.x;
    s[n++] = vp.y;
    s[n++] = vp.width;
    s[n++] = vp.height;
    const c = view.camera;
    for (let k = 0; k < 3; k++) {
      s[n++] = c.position[k]!;
      s[n++] = c.direction[k]!;
      s[n++] = c.up[k]!;
      s[n++] = c.right[k]!;
    }
    s[n++] = c.fov;
    // The rest of the lens (`Camera.setIntrinsics`).
    s[n++] = c.shiftX;
    s[n++] = c.shiftY;
    s[n++] = c.pixelAspect;
    s[n++] = c.near;
    // A projection given as a matrix (`Camera.setProjection`): its 16
    // numbers and far plane (zeros without one).
    const given = c.givenProjection;
    for (let k = 0; k < 16; k++) {
      s[n++] = given ? given.matrix[k]! : 0;
    }
    s[n++] = given ? given.far : 0;
    // An orthographic projection by its height (`Camera.setOrthographic`):
    // its height and planes (zeros without one).
    const ortho = c.orthographic;
    s[n++] = ortho ? ortho.height : 0;
    s[n++] = ortho ? ortho.near : 0;
    s[n++] = ortho ? ortho.far : 0;
    s[n++] = this.renderers.get(view)!.exposure();
    s[n++] = view.clearColor[0];
    s[n++] = view.clearColor[1];
    s[n++] = view.clearColor[2];
    s[n++] =
      view.background === "atmosphere"
        ? (view.sunDisk ? 2 : 1) + (view.aerialPerspective ? 4 : 0)
        : 0;
    s[n++] = view.outputEncoding === "srgb" ? 0 : 1;
    s[n++] = view.observerRevision;
    const sun = view.lighting.sunIlluminance;
    s[n++] = sun === "atmosphere" ? -1 : sun;
    s[n++] = view.lighting.diffuseIbl;
    s[n++] = view.lighting.specularIbl;
    s[n++] = shownWorld(view).id;
    s[n++] = view.debugMode;
    s[n++] = view.lodTransitions === "smooth" ? 1 : 0;
    s[n++] = view.lodExponent;
    // The placements, and the body anchor (the body camera's).
    s[n++] = view.anchorRevision;
    s[n++] = view.bodyAnchor?.slot ?? -1;
    // Its other settings (`View.revision`: shadows, fxaa, its overlay
    // list...). The overlays' own fields are `viewChanged`'s.
    s[n++] = view.revision;
    return n;
  }

  stop(): void {
    this.running = false;
    // No phase runs now: what waits applies, and results apply as they come.
    this.scene.workers.jobs.phased = false;
    if (this.scheduled) {
      this.scheduled = false;
      cancelAnimationFrame(this.frameHandle);
    }
  }
  private running = false;

  /** Poses placed models' playing animations at their worlds' scene times. */
  private stepAnimations(): void {
    // Over a copy, since a step may stop its placement's ticking; copied
    // again only when the list changed, so a tick allocates nothing.
    const run = this.animationRun;
    if (this.animationStepsChanged) {
      this.animationStepsChanged = false;
      run.length = 0;
      for (let i = 0; i < this.animationSteps.length; i++) {
        run.push(this.animationSteps[i]!.step);
      }
    }
    for (let i = 0; i < run.length; i++) {
      try {
        run[i]!();
      } catch (error) {
        this.reportLoopError("a model animation", error);
      }
    }
  }

  /**
   * Renders every enabled view now, whatever the render mode. Outside the
   * loop, the camera layer places each view's anchors first.
   */
  renderFrame(): void {
    if (!this.ticking) {
      this.checkLooks();
      this.checkLimits();
      this.stepAnimations();
      this.cameras.update();
      // Outside the loop nothing slices the fits: finish them, so a capture
      // shows every draw curvilinear.
      this.curvilinearTick(Infinity);
      // Outside the loop nothing slices the upload: finish it, so a
      // capture shows the stars.
      const sky = this.webgpu_?.raster.sky;
      while (sky?.uploading) {
        sky.advanceUpload();
      }
    }
    // Every enabled view draws: its picks are encoded in its frame.
    this.servePicks();
    this.device.render({ tilesetsUpdated: false });
  }

  /**
   * Hands each enabled view's picks to the device (`RenderDevice.encodePicks`);
   * how many. While the pick kernels compile (CS-1720: the later round, or
   * at once once a pick asks) none is handed over: the picks wait in their
   * queues, and the engine wakes when the kernels settle. Once one failed,
   * the device fails each pick it is handed (the engine's errors have the
   * pipeline).
   */
  private servePicks(): number {
    const pipelines = this.webgpu_?.ctx.pipelines;
    if (
      pipelines &&
      this.views.some((view) => this.pickService.wants(view)) &&
      pipelines.featureState("picks", this.wakeForKernels) === "waiting"
    ) {
      return 0;
    }
    let served = 0;
    const views = this.views;
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      if (view.enabled) {
        served += this.pickService.serve(view, this.device);
      }
    }
    return served;
  }

  /**
   * Ends the engine: it is marked dead and its in-flight waits reject with
   * an `AbortError`; then what it contains ends, newest first: its links,
   * views and worlds (with each world's tilesets, content and render
   * features), and its tilesets not yet in a world; then its device and
   * workers. Creating anything in it afterward throws. Does nothing a second
   * time.
   */
  dispose(): void {
    if (this.container.dead) {
      return;
    }
    // Ends the later round first, so `pipelinesReady` rejects with an
    // `AbortError` (a `whenReady` ends with its world, which ends below),
    // without waiting for the device to report its own end.
    this.webgpu_?.ctx.pipelines.endLater();
    // Cancels the one-off loads (`EngineScene.backgroundLoad`). A canceled job rejects
    // asynchronously, after this method has run, so the order against the job
    // system's own `destroy` doesn't matter: `GlareKernels` and `setSkyPack`
    // know the engine is gone and report nothing.
    this.scene.loads.abort();
    // Every pick still waiting settles now, and every pick after.
    this.pickService.end();
    // Every view's HDR reads, and every clamp's wait (CS-1469).
    for (const view of this.views) {
      endHdrReads(view, () => ended("View.readHdr: the engine was destroyed"));
    }
    this.clamping.end();
    // The tilesets' ray queries (`sampleHeightMostDetailed`): no loop loads
    // their tiles now.
    for (const tileset of this.tilesets) {
      tileset.endQueries("the engine was destroyed");
    }
    this.sourcesClosed = true;
    this.sources_?.destroy();
    this.scene.workers.jobs.destroy();
    this.stop();
    // Marked dead, then its children end, newest first (rule 1).
    this.container.end(ended("the engine was disposed"), (error) =>
      this.errors_.report(
        "resource",
        `Engine.dispose: something the engine contains threw as it ended: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
    // A view its end left behind stops being watched too.
    for (const view of this.views) {
      view.slots.get(UNWATCH)?.();
      view.slots.delete(UNWATCH);
    }
    // The suspended stages stop being watched (`suspended`, CS-1645).
    for (const unwatch of this.suspensionWatches.values()) {
      unwatch();
    }
    this.suspensionWatches.clear();
    this.bulkSlices.dispose();
    this.stopLaterWait?.();
    this.scene.workers.destroy();
    this.requests.dispose();
    this.device.destroy();
    this.errors_.dispose();
    this.slots.clear();
    // The loop is stopped for good: no listener is called again.
    this.afterTickListeners.length = 0;
    this.restoredListeners.length = 0;
  }

  /** `dispose` by its old name, until CS-978 renames the engine. */
  destroy(): void {
    this.dispose();
  }
}
