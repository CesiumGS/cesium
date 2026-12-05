/**
 * Benchmark suite schema (docs/design/benchmark-suite.md): datasets, scenes and scenarios, as
 * the catalogs (`catalog/public.json`, private manifests outside the repo)
 * write them, and the results a run produces. Engine-neutral: the same
 * scene and scenario run on every engine adapter.
 */

/** Where a dataset comes from. */
export type DatasetSource =
  /**
   * Cesium ion; `token`: 1.x's public default token (Sandcastle assets) or
   * the environment's. `google`: Google's tiles, which ion serves with a
   * key every account shares; with a Google Maps key (shareKeys.ts: pasted,
   * or VITE_GOOGLE_MAPS_KEY in development, which a headless run passes at
   * run time), the run uses that key instead (its own quota).
   */
  | {
      kind: "ion";
      asset: number;
      token?: "default" | "env";
      google?: boolean;
    }
  /** Served from 1.x's test data in test/fixtures/1x (`/specs-data/...`). */
  | { kind: "specs"; path: string }
  /** A URL (public data, or a private share). */
  | { kind: "url"; url: string }
  /** Produced in the page by a deterministic generator. */
  | { kind: "generator"; generator: string; params: Record<string, number> };

/**
 * License review of a dataset (docs/design/benchmark-suite.md, "Manifests and storage"). The public catalog may hold
 * only "redistributable" (compatible with CesiumJS's Apache-2.0 license:
 * public domain, CC0, CC BY, Apache, MIT...) and "stream-only" (referenced,
 * never copied, under the provider's terms). A private manifest may hold
 * only data cleared for commercial use at Bentley: "commercial-ok", or
 * "redistributable", or "stream-only" through Bentley's own account
 * (token "env"). Anything else, including non-commercial licenses, is
 * refused by the loader.
 */
export interface DatasetLicense {
  /** License name as published (e.g. "CC BY 4.0"), or the terms used. */
  name: string;
  status: "redistributable" | "stream-only" | "commercial-ok";
  /** Where the license was checked (URL or document), and notes. */
  source?: string;
  notes?: string;
}

export interface Dataset {
  id: string;
  /** Shown in reports instead of `id` (private datasets: an alias only). */
  title: string;
  kind: "3dtiles" | "terrain" | "imagery" | "gltf";
  source: DatasetSource;
  /** Content formats, for engine support checks ("b3dm", "pnts", ...). */
  formats?: string[];
  /** Required: reviewed before a dataset enters a catalog. */
  license: DatasetLicense;
  /** Approximate size, bytes (informational). */
  bytes?: number;
  /** Checksum of the files (store.mjs), for local and mirrored datasets. */
  sha256?: string;
  /** Mirroring allowed by the license and terms (else streamed live). */
  mirror?: boolean;
  /** Private manifest only: never printed by name in shared reports. */
  private?: boolean;
}

/** A camera pose: Earth-fixed position (float64), look direction and up. */
export interface Pose {
  position: [number, number, number];
  direction: [number, number, number];
  up: [number, number, number];
}

/** How the camera moves during a scenario's motion phase. */
export type CameraScript =
  /**
   * Orbit a target (degrees, meters) at a range and pitch, heading swept
   * through `sweep` degrees; `target: "frame"` uses the first tileset's
   * root bounding sphere, with `range` in sphere radii.
   */
  | {
      kind: "orbit";
      target: [number, number, number] | "frame";
      range: number;
      pitch: number;
      heading?: number;
      sweep?: number;
    }
  /** Recorded poses, interpolated over the motion phase. */
  | { kind: "path"; poses: Pose[] }
  /**
   * 1.x `camera.flyTo` (CameraFlightPath in 3D) from one view to another,
   * as the Viewer's geocoder does: up to a fifth of the distance and down
   * again. Lasts what 1.x's flight would (at most 3 s) unless `seconds`,
   * whatever the scenario's motion time; the sun follows the camera.
   */
  | {
      kind: "flight";
      from: FlightView;
      to: FlightView;
      seconds?: number;
    };

/** A flight's end: the view of a target (degrees, meters) as an orbit's start. */
export interface FlightView {
  target: [number, number, number];
  range: number;
  pitch: number;
  heading?: number;
}

export interface SceneLayer {
  dataset: string;
  /** 1.x `enableCollision`; 2.0 `enableCollision`. */
  collision?: boolean;
  /** Generator datasets: placement (degrees, meters). */
  at?: [number, number, number];
}

export interface Scene {
  /** Image checks: points of the camera path (0..1) to capture; default [0]. */
  checks?: number[];
  /** Render settings over the catalog's (e.g. 1.x HDR off for unlit content). */
  render?: Partial<RenderSettings>;
  id: string;
  title: string;
  /**
   * Scenarios this scene never runs, by scenario id, each with the reason
   * (CS-1174). A run lists every skip and its reason.
   */
  skip?: Record<string, string>;
  /** Catalog group (docs/design/benchmark-suite.md, "Catalog (initial)"): A classic Cesium, B large public, C 2.0's architecture. */
  group: "A" | "B" | "C";
  /** Runs only in the tier of this id: left out of the default set, every other tier and the area picks (`--scenes` still names it). */
  tierOnly?: string;
  description?: string;
  /** The catalog's areas the scene measures (`--changed` picks scenes by them). */
  areas?: string[];
  /** The globe: none, the ellipsoid, or terrain from a dataset. */
  globe: "none" | "ellipsoid" | { terrain: string };
  /** Imagery on the globe (a dataset id), if any. */
  imagery?: string;
  layers: SceneLayer[];
  camera: CameraScript;
  /** Canvas size in CSS pixels (pixel ratio 1). */
  width?: number;
  height?: number;
}

/**
 * A group D scene (catalog/dev.json; docs/superpowers/plans/2026-11-13-dyno-dev-harness.md,
 * section 3): a gallery example with its parameters, run by the example
 * host page (example.html) from the frozen build like any scene. Only
 * 2.0 runs it; it has no camera script (the example frames itself, or the
 * host applies a `camera` parameter) and no motion.
 */
export interface ExampleScene {
  id: string;
  title: string;
  group: "D";
  description?: string;
  /** The example's id in examples/index.ts. */
  example: string;
  /**
   * The example's own URL parameters, as it reads them (`x`, `view`), and
   * the host's `camera` (`lon,lat,height,heading,pitch,range`: degrees and
   * meters, the height above the ellipsoid as drawn). A configuration's
   * `param.` settings override them.
   */
  params?: Record<string, string | number>;
  /** `view.` settings the scene always runs with (`{ shadows: true }`). */
  view?: ViewSettings;
  /** The catalog datasets the example streams, for the licensing rule. */
  datasets: string[];
  /** The settle rule (exampleDriver.ts): how long the view must hold, and the cap. */
  settle?: { holdMs?: number; capSeconds?: number };
  /** Image checks (CS-397): what must hold for a capture ("settled"). */
  checks?: string[];
  /** Named crops of the image, [x0, y0, x1, y1] as shares of its size (CS-395). */
  crop?: Record<string, [number, number, number, number]>;
  areas?: string[];
  /** Engines that run it ("2.0"): examples have no 1.x adapter. */
  engines?: string[];
  /** Measures `trianglesTerrainOnly`: the other tilesets hidden for a moment. */
  terrainOnly?: boolean;
  /** Measures the stretched error in a second page load (`probe=sse`). */
  probe?: "sse";
  /** Canvas size in CSS pixels (pixel ratio 1); default 1280×720. */
  width?: number;
  height?: number;
}

export interface Scenario {
  id: string;
  title: string;
  /** Seconds of camera motion after the initial load settles. */
  motionSeconds: number;
  /** Seconds to wait for the initial view to settle before giving up. */
  settleTimeoutSeconds: number;
  /** "cold": fresh browser context; "warm": the same scene loaded again in the same page. */
  cache: "cold" | "warm";
  /**
   * false: no vsync or frame-rate limit (Chromium flags). The frame
   * interval is then how often the page submits a frame, not what one
   * costs: requestAnimationFrame doesn't wait for the GPU
   * (FRAME_TIMING.md).
   */
  vsync?: boolean;
  /**
   * "gpu": each tick of the motion waits for the GPU to finish the frame
   * before the next (GPU-paced), so the frame interval is a frame's whole
   * cost, measured the same way for both engines (FRAME_TIMING.md).
   */
  pace?: "gpu";
  /**
   * Picks to make once the start view has settled, before the motion
   * (pickPlan.ts): single picks on an idle view, single picks while the
   * view renders, and a hover sequence. Sets `pickMs` and `pickMsP95`.
   */
  picks?: { idle: number; rendering: number; hover: number };
}

/**
 * An engine with its settings. In the catalog, a setup ("1.x", "2.0",
 * "2.0+stepwise"); in a run, resolved from an engine spec (engines.mjs)
 * with its build: `id` names both ("1.146.0", "2.0@main+stepwise").
 */
export interface EngineConfig {
  id: string;
  engine: "1.x" | "2.0";
  /** The catalog setup it runs (runs only). */
  setup?: string;
  /** Where the build came from (runs only). */
  source?:
    | { kind: "release"; version: string; integrity?: string }
    | { kind: "tree"; ref: string }
    | { kind: "ref"; ref: string; sha: string };
  /**
   * How the suite page loads it (runs only): the 1.x build ("1.146.0",
   * "ref:<sha>"; none: the working tree's) and the dev server of a 2.0
   * built at another ref.
   */
  page?: { cesium?: string; server?: string };
  /** 2.0 selection policy. */
  policy?: "budgeted" | "stepwise";
  maximumScreenSpaceError?: number;
  /** Budgeted options from engine variants (2.0+motionBenefit=0), numeric. */
  motionBenefit?: number;
  prefetchErrorScale?: number;
  opportunisticRatio?: number;
  skipLevels?: number;
  /** Render settings over the catalog's (e.g. 1.x out of the box). */
  render?: Partial<RenderSettings>;
  /**
   * The View's settings from `view.` variants (settings.mjs), typed:
   * 2.0+view.lodExponent=0.5 → { lodExponent: 0.5 }. 2.0 only.
   */
  view?: ViewSettings;
  /**
   * An example's parameters from `param.` variants (2.0+param.x=10 →
   * { x: 10 }), over the example scene's own. Example scenes only.
   */
  param?: Record<string, string | number | boolean>;
  /**
   * Development-only engine knobs from `tune.` variants
   * (2.0+tune.shadow.normalOffsetTexels=4 → { shadow: { normalOffsetTexels: 4 } }).
   * The shadow knobs are example scenes'; `pick.window` is the catalog's
   * pick scenes'.
   */
  tune?: TuneSettings;
}

/** A configuration's `tune.` settings (settings.mjs's registry). */
export interface TuneSettings {
  /** The sun's shadows (packages/core/src/scene/shadowTuning.ts). */
  shadow?: {
    /** `ShadowTuning.normalOffsetTexels`. */
    normalOffsetTexels?: number;
    /** `ShadowTuning.offsetNormal`. */
    offsetNormal?: "geometric" | "drawn";
    /** `ShadowTuning.skirtCasters`. */
    skirtCasters?: boolean;
    /** `ShadowCasterBias.depthBias`. */
    depthBias?: number;
    /** `ShadowCasterBias.slopeBias`. */
    slopeBias?: number;
  };
  /**
   * Picking (docs/design/pick-query-service.md, step 4a). Read before
   * `Engine.create`.
   */
  pick?: {
    /**
     * The pick window as every pick's path (arm B), instead of the
     * full-screen ID target (arm A, the default). The switch is CS-1919's:
     * until it lands the setting is accepted, recorded and has no effect.
     */
    window?: boolean;
  };
}

/** A configuration's `view.` settings (settings.mjs's registry). */
export interface ViewSettings {
  /** `View.lodExponent`, 0 to 1. */
  lodExponent?: number;
  /** `View.shadows`. */
  shadows?: boolean;
  /** `View.debug`. */
  debug?:
    | "off"
    | "level"
    | "tiles"
    | "error"
    | "state"
    | "stretch"
    | "skirts"
    | "cascade";
  /** `View.occlusionCulling`. */
  occlusionCull?: "on" | "off";
  /** `OcclusionFeedback.coarsen`. */
  coarsen?: boolean;
  /** `View.lodTransitions`. */
  lod?: "smooth" | "pop";
}

/**
 * How a frame is rendered, the same for every engine in a comparison
 * (apples to apples): the catalog declares them, configurations may
 * override them, and each run records what the engine actually used.
 */
export interface RenderSettings {
  /**
   * Drawing-buffer pixels per CSS pixel: a number (1: CSS resolution,
   * 1.x's default on high-DPI displays) or "device" (devicePixelRatio).
   */
  pixelRatio: number | "device";
  msaaSamples: number;
  /** HDR rendering with tone mapping (2.0 always; 1.x `highDynamicRange`). */
  hdr: boolean;
  fxaa: boolean;
  /** 1.x fog (also lowers distant detail); 2.0 has none yet. */
  fog: boolean;
  /**
   * `CESIUM_primitive_outline` edges (e.g. OSM Buildings; 1.x
   * `showOutline`); 2.0 doesn't draw them yet.
   */
  outlines: boolean;
  /**
   * The sun, fixed (1.x otherwise follows the wall clock): elevation and
   * azimuth in degrees over the point below the camera at the start of
   * the camera path, a directional light in both engines (the parity
   * harness's convention).
   */
  sun: { elevation: number; azimuth: number };
}

/** The render settings an engine actually used, read back after a run. */
export interface EffectiveRender {
  width: number;
  height: number;
  pixelRatio: number;
  msaaSamples: number;
  hdr: boolean;
  fxaa: boolean;
  fog: boolean;
  outlines: boolean;
}

/**
 * A budget (docs/design/benchmark-analysis-and-experience.md, Communicate; Lighthouse budgets): a limit on a
 * metric for a configuration, absolute (`max`, in the metric's raw unit)
 * or relative to the run's baseline (`maxRatio`), for every scene or the
 * listed ones, optionally one scenario.
 */
export interface Budget {
  id: string;
  metric: string;
  /** The setup it applies to ("2.0": every build of 2.0's setup). */
  setup: string;
  max?: number;
  maxRatio?: number;
  scenes?: string[];
  scenario?: string;
  label: string;
}

/** What one run of a scene × scenario × config measured. */
export interface RunMetrics {
  status: "ok" | "unsupported" | "timeout" | "error";
  /** The engine build that ran (1.x: Cesium.VERSION). */
  engineVersion?: string;
  message?: string;
  /** The motion's length when the camera script sets it (flights), s. */
  motionSeconds?: number;
  /** When the motion started and ended, ms from load start (waterfall phases). */
  motionMs?: [number, number];
  /**
   * Bytes of requests started before the motion (the load until settled)
   * and from it on, set by the CLI: 2.0 vs 1.x judges the first only.
   */
  bytesLoad?: number;
  bytesMotion?: number;
  /** Load start to the first frame with content drawn, ms. */
  firstContentMs?: number;
  /** Load start until the initial view settled (nothing loading), ms. */
  settleMs?: number;
  /**
   * Example scenes: whether the settle rule held before its cap. A run
   * that hit the cap is not settled, not failed: its metrics are kept,
   * with why (`settleReason`) and the content request rate over its last
   * 30 s (`requestRateEnd`, requests per second: still rising or not).
   */
  settled?: boolean;
  settleReason?: string;
  requestRateEnd?: number;
  /** When the settle rule decided, ms since 1970 (the page's; the CLI drops it). */
  decidedAt?: number;
  /**
   * The development metrics (docs/superpowers/plans/2026-11-13-dyno-dev-harness.md,
   * section 4), by key: `tiles.<label>`, `tilesKnown.<label>`,
   * `requests.<label>` (a tileset's own requests), `requests.<class>` and
   * `bytes.<class>` (the browser's requests by host class: imagery,
   * ionContent, ionEndpoint, google, other), `triangles`, `draws`,
   * `trianglesTerrainOnly`, `gpuPass.<name>` and `gpuPassP90.<name>` (ms),
   * `stretchedErrorMax`, `stretchedErrorP99`, `stretchedErrorOver`
   * (`probe=sse`) and `pageErrors`. Summaries hold them as cells' metrics.
   */
  dev?: Record<string, number>;
  /** During motion: frame intervals (requestAnimationFrame), ms. */
  frameP50?: number;
  frameP95?: number;
  frameP99?: number;
  /** Frames over 2 and 3 vsyncs at 60 Hz, and over 100 ms (hitches). */
  over33?: number;
  over50?: number;
  over100?: number;
  /** 99.9th percentile frame interval and the intervals' spread, ms. */
  frameP999?: number;
  frameStdDev?: number;
  /** What the engine rendered with (drawing buffer, MSAA, HDR...). */
  render?: EffectiveRender;
  /**
   * What the view held for every `view.` setting after settling (2.0),
   * read back from the page: the CLI checks the asked ones against it.
   */
  view?: Record<string, unknown>;
  /**
   * What the page held for every `tune.` setting after settling, by id
   * (runs with `tune.` settings only): checked as `view` is.
   */
  tune?: Record<string, unknown>;
  /** Every motion frame interval, ms (percentile curves). */
  intervals?: number[];
  /**
   * The camera path during motion: [progress 0..1, longitude°, latitude°,
   * height m] at 50 points (track maps).
   */
  path?: Array<[number, number, number, number]>;
  frames?: number;
  /** Main-thread time inside the engine's frame call, ms (median, p95). */
  cpuP50?: number;
  cpuP95?: number;
  /**
   * GPU time per frame, ms: the median of the measured frames in the
   * motion, each counted once (FRAME_TIMING.md). 2.0: timestamp queries;
   * 1.x: WebGL 2's TIME_ELAPSED query. Before CS-1152, 2.0's was the
   * smoothed value read every tick.
   */
  gpuP50?: number;
  /** How many measured frames `gpuP50` is the median of. */
  gpuSamples?: number;
  /**
   * The GPU timer that measured `gpuP50` (gpuTimer.mjs): absent, 1
   * (2.0, passes summed); 2 (2.0, overlap counted once;
   * src/gpu/GpuTimer.ts `version`, its smoothed value read every tick);
   * 3 (2.0, the same engine timer, each measured frame's own result);
   * 101 (1.x, WebGL 2's TIME_ELAPSED query around the frame).
   */
  gpuTimer?: number;
  /**
   * How the motion started (gpuTimer.mjs `MOTION_START`): absent, behind
   * whatever the settle had queued; 2, with the GPU idle.
   */
  motionStart?: number;
  /** Why a run failed, where Dyno acts on it: "device-lost" stops its scene and scenario. */
  reason?: "device-lost";
  /** The scenario's pacing ("gpu": GPU-paced, `Scenario.pace`). */
  pace?: "gpu";
  /**
   * GPU-paced only: from the frame call's return to the GPU finished,
   * ms (median). With `cpuP50` it makes up the frame interval.
   */
  gpuWaitP50?: number;
  /**
   * How uploads were paced (src/scene/uploadPacing.ts
   * `UPLOAD_PACING_VERSION`): absent, 1, per tick; 2, by elapsed time.
   * Only recorded: nothing keeps the versions apart yet.
   */
  uploadPacing?: number;
  /**
   * Which occlusion feedback selection ran with (src/streaming/occlusion.ts
   * `OCCLUSION_FEEDBACK_VERSION`): absent, none; 1, tile boxes against the
   * view's own depth pyramid. Only recorded.
   */
  occlusionFeedback?: number;
  /** `gpuP50` of older timers (1, 2), kept apart at reading (gpuTimer.mjs). */
  gpuSummedP50?: number;
  gpuSmoothedP50?: number;
  /** Long animation frames (over 50 ms) and the worst blocking time, ms. */
  longFrames?: number;
  worstBlockingMs?: number;
  /**
   * After the run, after full collections: JS objects on the main thread
   * and in workers, bytes (CDP; before r39 `performance.memory`, which
   * counted garbage and buffers too).
   */
  heapBytes?: number;
  /** After the run: ArrayBuffer and WebAssembly memory, main and workers. */
  bufferBytes?: number;
  /** Workers whose memory the two above include. */
  workers?: number;
  /**
   * Each content request's URL and purpose (2.0: base, intermediate, view,
   * prefetch, sample). The CLI tags the waterfall with them and drops
   * these.
   */
  purposes?: Array<[string, string]>;
  /**
   * After the run (2.0): requests by purpose with their bytes, loads drawn,
   * loads evicted undrawn and cancellations (the inspector's numbers).
   */
  purposeStats?: Array<{
    label: string;
    requests: number;
    bytes: number;
    drawn: number;
    unused?: number;
    canceled?: number;
  }>;
  /** Requests and bytes received during the whole run. */
  requests?: number;
  bytes?: number;
  /** Time to settle again after motion stops, ms. */
  resettleMs?: number;
  /**
   * Pick scenes (`Scenario.picks`; pickPlan.ts): a pick's time from its
   * request to its answer over every sequence, 50th and 95th percentile,
   * ms. Each sequence's own are in `dev` as `pickMs.<sequence>` and
   * `pickMsP95.<sequence>`.
   */
  pickMs?: number;
  pickMsP95?: number;
  /** Picks made, and how many found a feature. */
  picks?: number;
  pickHits?: number;
  /**
   * Per-frame series for charts (downsampled to at most 1,000 points,
   * keeping each bucket's worst frame): seconds since the phase began,
   * frame interval ms, CPU ms in the engine, GPU ms (2.0).
   */
  series?: {
    load: Array<[number, number, number]>;
    motion: Array<[number, number, number, number | null]>;
  };
}

/** What a run was for: the integration branch's history, or anything else. */
export type RunPurpose = "baseline" | "dev";

/**
 * What every run kind records about itself (bench/suite/identity.mjs). Runs
 * written before it have none of these, and read as baseline runs.
 */
export interface RunIdentity {
  /** `<ISO stamp>-<machine>`: the results file's name without `.json`. */
  id: string;
  purpose: RunPurpose;
  /** The tracker item, `CS-<n>`. */
  item?: string;
  study?: string;
  /** The worktree's folder name, or "main checkout"; never a path. */
  worktree: string;
  /** The integration branch and the commit this tree branched from it. */
  base: { ref: string; sha?: string };
  /** The machine's alias: BENCH_MACHINE, else the platform and GPU vendor. */
  machine: string;
  /** The machine whose servers the pages came from (the same, locally). */
  servedFrom: string;
  /**
   * Who may read the result, from an open set: `confidential` (the default),
   * `internal`, `public` or another short lowercase word (CS-737,
   * bench/suite/storage/labels.mjs). A run's own label never changes; a
   * relabel is an event. Runs written before it have none and read with the
   * store's default.
   */
  classification?: string;
  /** Where the result may go: `this-machine` (the default), `synced-store` or `anywhere`. */
  destination?: string;
  /** The device, its configuration and the state before the run (CS-733). */
  device?: RunDevice;
  configuration?: RunConfiguration;
  state?: RunState;
}

/** One computer that runs measurements (bench/suite/devices.mjs). */
export interface RunDevice {
  /** 128 random bits in base32; absent on a machine that hasn't enrolled. */
  id?: string;
  enrolled?: false;
  /** What views and run ids show; fixed once enrolled. */
  alias: string;
  label?: string;
  /** No serial number, UUID, MAC, IP, host name or user name. */
  hardware: {
    platform: string;
    cpu: string;
    cores: number;
    memoryGiB: number;
    gpus: Array<{ vendor: string; architecture: string; description: string }>;
    form: "laptop" | "desktop" | "unknown";
    source: "os";
  };
  hardwareKey: string;
  /** `<gpu vendor>-<gpu architecture>-<form>`: the stratum for studies. */
  class: string;
  /** The live hardware differs from enrollment (a memory upgrade, a new GPU). */
  hardwareChanged?: { enrolledKey: string; fields: string[] };
}

/** What the software and settings were. `configKey` hashes every field but the tools. */
export interface RunConfiguration {
  os?: string;
  browser?: string;
  browserMode?: string;
  browserArgs?: string[];
  uncappedArgs?: string[];
  viewport?: string;
  gpuDriver?: string;
  gpuMaxClockMHz?: number;
  powerPlan?: string;
  servedFrom?: string;
  tools?: Record<string, string | undefined>;
  configKey: string;
  /** `configKey` without version numbers: what a Trends series follows. */
  seriesKey: string;
}

/** What the machine was doing: recorded, never part of a key. */
export interface RunState {
  before: {
    power?: "ac" | "battery";
    battery?: number;
    loadAverage?: number[];
    thermal?: string;
    memoryPressure?: string;
    gpuComputeProcesses?: number;
    idleGpuTemperatureC?: number;
    idleGpuHeadroomC?: number;
    idleCpuUtility?: number;
  };
  /** The whole run's span, summarized; the samples are the run's `timeline`. */
  during?: Record<string, unknown>;
}

/** A study's kind (bench/suite/studies.mjs; work/studies/README.md). */
export type StudyKind = "comparison" | "sweep" | "feasibility" | "calibration";
export type StudyStatus = "open" | "concluded" | "abandoned";
/** A study's verdict. A run has a result and a validity, never a verdict. */
export type StudyOutcome = "supported" | "refuted" | "inconclusive";

/** One study in the list (GET /bench-results/studies/index.json; `dyno studies --json`). */
export interface StudyRow {
  id: string;
  title: string;
  kind: StudyKind | null;
  item: string | null;
  status: StudyStatus | null;
  created: string | null;
  instruments: string[];
  /** The question's first line. */
  question: string;
  outcome: StudyOutcome | null;
  /** The decision item the verdict informs. */
  decision: string | null;
  /** The devices the verdict holds for. */
  holds_for: string[];
  branch: string;
  /** From the repository's top level. */
  path: string;
  /** Changed in this worktree and not committed yet. */
  uncommitted: boolean;
  /** Whether the file passes the validator (dyno study check). */
  valid: boolean;
  /** A study that exists only on another local branch, read through git. */
  readOnly?: boolean;
}

/** One run a study draws on, without its values (GET /bench-results/studies/<id>). */
export interface StudyEvidence {
  id: string;
  /** False for a run made on another machine: shown by id and machine. */
  inStore: boolean;
  machine: string;
  kind: string | null;
  instrument: string | null;
  /** Made for the study (the run's `study`), attached, or cited. */
  made: boolean;
  attached: boolean;
  cited: boolean;
  validity: "valid" | "warning" | "invalid" | "unknown";
  health?: { ok: boolean; reasons: string[]; unknown: string[] };
}

/** A study as Dyno's Studies page reads it (GET /bench-results/studies/<id>). */
export interface StudyView {
  id: string;
  path: string;
  branch: string;
  /** The front matter as written: strings, and lists of strings. */
  study: Record<string, string | string[]>;
  sections: Partial<
    Record<"Question" | "Hypothesis" | "Design" | "Notes" | "Verdict", string>
  >;
  errors: string[];
  warnings: string[];
  evidence: StudyEvidence[];
  /** The verdict computed from the pre-stated criteria, so far. */
  computed: {
    outcome: StudyOutcome;
    holds_for: string[];
    reasons: string[];
    warnings: string[];
    settle: string | null;
    excluded: Array<{ id: string; machine: string; reasons: string[] }>;
    /** Relative changes and probabilities, never milliseconds or bytes. */
    readout: string[];
  };
}
