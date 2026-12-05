import type { WebGpuDevice } from "../render/webgpuDevice.ts";
import { EngineErrors } from "../gpu/EngineErrors.ts";
import type { DeviceChoices, Paths } from "../profile/paths.ts";
import type { CenterPassSelfTest } from "../gpu/centerPassProbe.ts";
import { deviceCapacities, type DeviceCapacities } from "../gpu/limits.ts";
import { MipGenerator } from "../gpu/MipGenerator.ts";
import {
  LaterPipelines,
  type LaterLoss,
  type LaterReport,
  type LaterState,
} from "../gpu/laterPipelines.ts";
import { Environment } from "../gpu/Environment.ts";
import {
  CAP_PARITY_FORMAT,
  PICK_DEPTH_FORMAT,
  PICK_FORMATS,
  PROPERTY_TEXTURES,
  PROPERTY_TEXTURE_BINDING,
  VIEW_SIZE,
} from "../render/layout.ts";
import aoWgsl from "../shaders/generated/ao.wgsl?raw";
import { SHADOW_CASCADES, SHADOW_SIZE, SHADOWS_SIZE } from "./shadows.ts";
import { casterBiasForPipelines } from "./shadowTuning.ts";
import { pickWindowSwitch } from "./pickWindow.ts";
import cullWgsl from "../shaders/generated/cull.wgsl?raw";
import diceWgsl from "../shaders/generated/dice.wgsl?raw";
import pointCullWgsl from "../shaders/generated/pointCull.wgsl?raw";
import splatWgsl from "../shaders/generated/splat.wgsl?raw";
import sectionCapWgsl from "../shaders/generated/sectionCap.wgsl?raw";
import scatterWgsl from "../shaders/generated/scatter.wgsl?raw";
import raycastWgsl from "../shaders/generated/raycast.wgsl?raw";
import surfaceWgsl from "../shaders/generated/surface.wgsl?raw";
import surfaceVertexWgsl from "../shaders/surfaceVertex.wgsl?raw";
import type { ChainPipelines } from "../render/post/chain.ts";
import type { GlarePipelines } from "../render/post/glare.ts";
import presentWgsl from "../shaders/generated/present.wgsl?raw";
import overlayWgsl from "../shaders/generated/overlay.wgsl?raw";
import pickWgsl from "../shaders/generated/pick.wgsl?raw";
import pickDomainWgsl from "../shaders/generated/pickDomain.wgsl?raw";
import meterWgsl from "../shaders/generated/meter.wgsl?raw";
import adaptWgsl from "../shaders/generated/adapt.wgsl?raw";
import lightsWgsl from "../shaders/generated/lights.wgsl?raw";
import depthRangeWgsl from "../shaders/generated/depthRange.wgsl?raw";
import hzbWgsl from "../shaders/generated/hzb.wgsl?raw";
import occlusionQueryWgsl from "../shaders/generated/occlusionQuery.wgsl?raw";
import glareWgsl from "../shaders/generated/glare.wgsl?raw";
import compositeWgsl from "../shaders/generated/composite.wgsl?raw";
import fxaaWgsl from "../shaders/generated/fxaa.wgsl?raw";
import { CLUSTERS_SIZE, LIGHTS_SIZE } from "./lights.ts";
import { DEFAULT_STAGES, type CustomShader } from "./CustomShader.ts";
import { POINT_STYLE_DEFAULTS } from "./pointStyle.ts";
import {
  NO_ROUTE_WGSL,
  ROUTE_BOUNDARY,
  SURFACE_BOUNDARY,
  SURFACE_VERTEX_BOUNDARY,
  WgslLinker,
  compileFailure,
  linkChecked,
  wgslUnit,
  type Boundary,
  type LinkedModule,
  type Linker,
  type ShaderUnit,
} from "../shaders/link/index.ts";
import type { RouteVariant } from "./routeVariant.ts";
import { CLIP_TABLE_BYTES, isClipped, unclipped } from "./world/clips.ts";
import { ShaderCache } from "./ShaderCache.ts";
import { ShaderBindings } from "./ShaderBindings.ts";
import { gpuDestroys, type DeferredDestroys } from "../gpu/deferredDestroys.ts";
import { checkLinkedModule } from "../render/features/shaderSeam.ts";
import { UNIFORM_BINDING, textureBinding } from "./uniforms.ts";
import { kindPipelineLayout } from "../vector/kernels.ts";

/**
 * The single render-target configuration views draw their 3D content into.
 * Render bundles are keyed on it, so every view shares one bundle per world.
 * Views differ only after the bundle runs (present, post, overlays).
 */
export { POINT_STYLE_DEFAULTS };

export const SCENE_TARGETS = {
  // r32uint cannot be multisampled in WebGPU, so 32-bit feature IDs are
  // split across the two channels of rg16uint (lo, hi).
  // The third is display-referred color (unlit: photographs), kept apart
  // from scene-referred light so it is never tonemapped; alpha is its
  // coverage. 8-bit sRGB: the precision of the images it comes from.
  colorFormats: [
    "rgba16float",
    "rg16uint",
    "rgba8unorm-srgb",
  ] as GPUTextureFormat[],
  depthFormat: "depth32float" as GPUTextureFormat,
  sampleCount: 4,
};

/** The ID target's index among `SCENE_TARGETS.colorFormats` (`rg16uint`). */
export const ID_TARGET = 1;

/**
 * One shader's pipelines for every pass that draws content: the engine's
 * (`Pipelines`), or a custom shader's (`ShaderCache`), compiled from one
 * module so its vertex stage moves geometry the same way in all of them.
 */
export interface SurfacePipelines {
  opaque: GPURenderPipeline;
  opaqueDoubleSided: GPURenderPipeline;
  /** Line-list variant (CAD edges, glTF LINES); same shaders, no culling. */
  opaqueLines: GPURenderPipeline;
  /**
   * Point sets (`World.addPointMesh`): triangles outside the depth
   * prepass, depth-tested and written as they shade, as lines are; their
   * six vertices a point would cost twice in the prepass.
   */
  opaquePoints: GPURenderPipeline;
  /**
   * Instanced triangles (`PlacementOptions.instances`), one- and double-sided:
   * outside the depth prepass too. Instances are many small copies whose
   * vertices outnumber the samples they cover, so drawing them twice
   * costs more than shading over each other saves (100,000 milk trucks:
   * 40 ms against 75).
   */
  opaqueInstanced: GPURenderPipeline;
  opaqueInstancedDoubleSided: GPURenderPipeline;
  /**
   * The sun's shadow-map casters: depth only, and double-sided; "masked"
   * for materials that cut out (a fragment stage that discards).
   */
  shadow: GPURenderPipeline;
  shadowDoubleSided: GPURenderPipeline;
  shadowMasked: GPURenderPipeline;
  shadowMaskedDoubleSided: GPURenderPipeline;
  /**
   * Height captures (Engine `addHeightCapture`): the casters' depth from
   * above without the shadows' depth bias, which would offset heights on
   * slopes.
   */
  height: GPURenderPipeline;
  heightDoubleSided: GPURenderPipeline;
  heightMasked: GPURenderPipeline;
  heightMaskedDoubleSided: GPURenderPipeline;
  /** The depth and normal prepass (ambient occlusion), and double-sided. */
  prepass: GPURenderPipeline;
  prepassDoubleSided: GPURenderPipeline;
  /**
   * The opaque pass's depth, first (`World.depthBundle`): depth only, with
   * the opaque pass's discards; masked (alpha cutoff) or not, one- or
   * double-sided. Its triangles then shade at equal depth, each pixel's
   * sample once, not every fragment drawn over it.
   */
  depth: GPURenderPipeline;
  depthDoubleSided: GPURenderPipeline;
  depthMasked: GPURenderPipeline;
  depthMaskedDoubleSided: GPURenderPipeline;
  /**
   * Translucency (surface.slang), one- and double-sided: blended
   * surfaces into per-pixel lists ("exact"), or their moments, then their
   * light weighted by what shows through in front ("moments"). Bound with
   * `translucentLayout` as group 3.
   */
  translucentList: GPURenderPipeline;
  translucentListDoubleSided: GPURenderPipeline;
  translucentMoments: GPURenderPipeline;
  translucentMomentsDoubleSided: GPURenderPipeline;
  translucentColor: GPURenderPipeline;
  translucentColorDoubleSided: GPURenderPipeline;
  /**
   * The same for patch draws (`vsPatch`, with the trim test of every face:
   * there is no depth attachment, so no early depth to keep for the
   * untrimmed ones; an untrimmed face carries no trim and is covered).
   */
  translucentListPatch: GPURenderPipeline;
  translucentListPatchDoubleSided: GPURenderPipeline;
  translucentMomentsPatch: GPURenderPipeline;
  translucentMomentsPatchDoubleSided: GPURenderPipeline;
  translucentColorPatch: GPURenderPipeline;
  translucentColorPatchDoubleSided: GPURenderPipeline;
  /**
   * Patch draws (`World.addPatchMesh`), one- and double-sided: the pass's
   * vertex stage is `vsPatch` (`vsPatchDepth` in the depth-only passes),
   * one instance a chunk of cells from the draw's own list. In the
   * opaque pass they shade at the depth `depthPatch` wrote. `Trimmed`: a
   * patch draw of faces with a trim, whose fragment stage tests it and
   * discards (surface.slang `trimCovered`); kept apart so the others
   * keep early depth.
   */
  opaquePatch: GPURenderPipeline;
  opaquePatchDoubleSided: GPURenderPipeline;
  depthPatch: GPURenderPipeline;
  depthPatchDoubleSided: GPURenderPipeline;
  shadowPatch: GPURenderPipeline;
  shadowPatchDoubleSided: GPURenderPipeline;
  heightPatch: GPURenderPipeline;
  heightPatchDoubleSided: GPURenderPipeline;
  prepassPatch: GPURenderPipeline;
  prepassPatchDoubleSided: GPURenderPipeline;
  opaquePatchTrimmed: GPURenderPipeline;
  opaquePatchTrimmedDoubleSided: GPURenderPipeline;
  depthPatchTrimmed: GPURenderPipeline;
  depthPatchTrimmedDoubleSided: GPURenderPipeline;
  shadowPatchTrimmed: GPURenderPipeline;
  shadowPatchTrimmedDoubleSided: GPURenderPipeline;
  heightPatchTrimmed: GPURenderPipeline;
  heightPatchTrimmedDoubleSided: GPURenderPipeline;
  prepassPatchTrimmed: GPURenderPipeline;
  prepassPatchTrimmedDoubleSided: GPURenderPipeline;
  /**
   * The pick variant (surface.slang, "the pick variant"): the opaque pass's
   * vertex stage and discards into a few pixels' targets (`PICK_FORMATS`),
   * writing the draw, its triangle and barycentrics, or a patch draw's
   * face and (u, v). One- and double-sided; masked or not, instanced or
   * not, they are one (the fragment stage tests the material).
   */
  pickSurface: GPURenderPipeline;
  pickSurfaceDoubleSided: GPURenderPipeline;
  pickSurfacePatch: GPURenderPipeline;
  pickSurfacePatchDoubleSided: GPURenderPipeline;
  pickSurfacePatchTrimmed: GPURenderPipeline;
  pickSurfacePatchTrimmedDoubleSided: GPURenderPipeline;
  /**
   * The pick window's lines and point sets (`opaqueLines`' and
   * `opaquePoints`' variants), for the pick window's switch
   * (scene/pickWindow.ts): made only while it is on (`WINDOW_ONLY_KEYS`).
   */
  pickLines: GPURenderPipeline;
  pickPoints: GPURenderPipeline;
}

/** One of a shader's pipelines (`SurfacePipelines`). */
export type SurfaceKey = keyof SurfacePipelines;

/** The kinds of draw the section caps' parity pass draws: meshes, patch faces, trimmed patch faces. */
export type CapParityKind = "mesh" | "patch" | "patchTrimmed";

/** A surface pipeline with the clip test on, for a view that has clips. */
export type ClippedKey = `${SurfaceKey}Clipped`;
/** What a custom shader's pipelines are asked for by. */
export type PipelineKey = SurfaceKey | ClippedKey;
export const isClippedKey = (key: PipelineKey): key is ClippedKey =>
  isClipped(key);
export const unclippedKey = (key: ClippedKey): SurfaceKey =>
  unclipped<SurfaceKey>(key);
/** A clipped pipeline's label ends with this: `surfacePipeline` sets its constant. */
const CLIPPED_LABEL = " (clipped)";

export const SURFACE_KEYS: readonly SurfaceKey[] = [
  "opaque",
  "opaqueDoubleSided",
  "opaqueLines",
  "opaquePoints",
  "opaqueInstanced",
  "opaqueInstancedDoubleSided",
  "shadow",
  "shadowDoubleSided",
  "shadowMasked",
  "shadowMaskedDoubleSided",
  "height",
  "heightDoubleSided",
  "heightMasked",
  "heightMaskedDoubleSided",
  "prepass",
  "prepassDoubleSided",
  "depth",
  "depthDoubleSided",
  "depthMasked",
  "depthMaskedDoubleSided",
  "translucentList",
  "translucentListDoubleSided",
  "translucentMoments",
  "translucentMomentsDoubleSided",
  "translucentColor",
  "translucentColorDoubleSided",
  "translucentListPatch",
  "translucentListPatchDoubleSided",
  "translucentMomentsPatch",
  "translucentMomentsPatchDoubleSided",
  "translucentColorPatch",
  "translucentColorPatchDoubleSided",
  "opaquePatch",
  "opaquePatchDoubleSided",
  "depthPatch",
  "depthPatchDoubleSided",
  "shadowPatch",
  "shadowPatchDoubleSided",
  "heightPatch",
  "heightPatchDoubleSided",
  "prepassPatch",
  "prepassPatchDoubleSided",
  "opaquePatchTrimmed",
  "opaquePatchTrimmedDoubleSided",
  "depthPatchTrimmed",
  "depthPatchTrimmedDoubleSided",
  "shadowPatchTrimmed",
  "shadowPatchTrimmedDoubleSided",
  "heightPatchTrimmed",
  "heightPatchTrimmedDoubleSided",
  "prepassPatchTrimmed",
  "prepassPatchTrimmedDoubleSided",
  "pickSurface",
  "pickSurfaceDoubleSided",
  "pickSurfacePatch",
  "pickSurfacePatchDoubleSided",
  "pickSurfacePatchTrimmed",
  "pickSurfacePatchTrimmedDoubleSided",
  "pickLines",
  "pickPoints",
];

/**
 * The surface keys only the pick window's switch draws with
 * (scene/pickWindow.ts): neither the engine's later round nor a custom
 * shader's compile makes them while it is off, so a context without it
 * pays nothing for them. With it on they are made with the rest, so the
 * window draws a custom shader's lines and points with its own stages.
 */
export const WINDOW_ONLY_KEYS: ReadonlySet<SurfaceKey> = new Set([
  "pickLines",
  "pickPoints",
]);
/** Whether `key` is one of `WINDOW_ONLY_KEYS`. */
export const isWindowOnlyKey = (key: string): boolean =>
  (WINDOW_ONLY_KEYS as ReadonlySet<string>).has(key);

/**
 * The engine's own surface pipelines a first frame draws with (CS-1711):
 * one- and double-sided triangles, cut out or not, in every pass a plain
 * mesh is drawn in or asked for in (opaque, its depth, the sun's shadows,
 * height captures, the ambient-occlusion prepass, picks). The sky, the
 * globe's tiles and a warm-up box need no other. The context is made, and
 * `Engine.create` resolves, once these are ready with the rest of the
 * first round (every pipeline that isn't one of the engine's surface ones).
 */
export const FIRST_SURFACE_KEYS: readonly SurfaceKey[] = [
  "opaque",
  "opaqueDoubleSided",
  "shadow",
  "shadowDoubleSided",
  "shadowMasked",
  "shadowMaskedDoubleSided",
  "height",
  "heightDoubleSided",
  "heightMasked",
  "heightMaskedDoubleSided",
  "prepass",
  "prepassDoubleSided",
  "depth",
  "depthDoubleSided",
  "depthMasked",
  "depthMaskedDoubleSided",
  "pickSurface",
  "pickSurfaceDoubleSided",
];

/**
 * The rest, compiled after the context is made (`LaterPipelines`): kinds a
 * first frame doesn't have yet (lines, point sets, instances, patch draws)
 * and translucency. A batch that needs one waits for it, drawn in no pass
 * until it is made (`Pipelines.surfaceState`), and in none if it failed.
 */
export const LATER_SURFACE_KEYS: readonly SurfaceKey[] = SURFACE_KEYS.filter(
  (key) => !FIRST_SURFACE_KEYS.includes(key),
);

/**
 * The render context's kernels for features a first frame doesn't show, by
 * feature (CS-1720), compiled in the later round with `LATER_SURFACE_KEYS`.
 * The one place that names which kernel a feature waits for: each pass asks
 * for its feature here (`Pipelines.featureState`, `kernelsMade`), and a
 * batch for the features its kind needs (surfaceKeys.ts `engineKeys`).
 *
 * - Points, patch draws and translucency: their batches wait, as for their
 *   later surface pipelines, drawn in no pass and a gap until made.
 * - Ambient occlusion, FXAA and overlays: the view draws without the
 *   feature, and its frame is a gap (`View`'s readiness), until made.
 * - Picks and ray casts: they wait to be encoded until made.
 * - Culling by occlusion and the tiles' occlusion queries: until made, a
 *   view culls by its frustum only and asks no query, which shows the same
 *   visible surfaces (they only skip what is hidden), so no gap; nothing
 *   asks them ahead of the round, which asks them first
 *   (`LATER_ROUND_ORDER`): they are on by default.
 *
 * The rest of the context's kernels draw every first frame and stay in the
 * first round: the cull of records and instances and the draw arguments,
 * the table upload (`scatter`), present (and its 8-bit image, which display
 * stages read too), exposure's meter and the eye's adaptation, the lights'
 * froxels and the depth range.
 */
export const KERNEL_FEATURES = {
  points: ["cullPoints", "writePointArgs", "splatResolve"],
  patches: ["dicePatches", "writePatchArgs"],
  translucency: ["translucentSort", "compositeExact", "compositeMoments"],
  ambientOcclusion: ["aoTrace", "aoDenoise"],
  fxaa: ["fxaa"],
  overlays: ["overlay"],
  picks: ["pick", "pickGather", "pickTriangle"],
  rays: ["raycast", "raycastFeature"],
  occlusionCulling: [
    "cullRecordsOccluded",
    "cullInstancesOccluded",
    "writeDrawArgsOccluded",
    "retestOccluded",
    "hzbLevel0",
    "hzbLevel0Pixels",
    "hzbReduce",
  ],
  tileOcclusion: [
    "hzbLevel0",
    "hzbLevel0Pixels",
    "hzbReduce",
    "occlusionQuery",
  ],
} as const satisfies Record<string, readonly (keyof Pipelines)[]>;

/** A feature whose kernels compile in the later round (`KERNEL_FEATURES`). */
export type KernelFeature = keyof typeof KERNEL_FEATURES;
/** One of the render context's kernels the later round makes. */
export type KernelKey = (typeof KERNEL_FEATURES)[KernelFeature][number];
/** What the later round makes: engine surface pipelines and the context's kernels. */
export type LaterKey = SurfaceKey | KernelKey;

/** Every kernel of the later round, each once, in `KERNEL_FEATURES`' order. */
export const LATER_KERNEL_KEYS: readonly KernelKey[] = [
  ...new Set(Object.values(KERNEL_FEATURES).flat()),
];

/**
 * The later round in the order it asks for its compiles: culling by
 * occlusion's and the tiles' queries' kernels first, since those features
 * are on by default and a view goes without them until they are made (its
 * frustum alone, every tile answered visible, so more tiles load); then the
 * surface pipelines, then the other kernels.
 */
const ON_BY_DEFAULT: ReadonlySet<KernelKey> = new Set([
  ...KERNEL_FEATURES.occlusionCulling,
  ...KERNEL_FEATURES.tileOcclusion,
]);
export const LATER_ROUND_ORDER: readonly LaterKey[] = [
  ...LATER_KERNEL_KEYS.filter((key) => ON_BY_DEFAULT.has(key)),
  ...LATER_SURFACE_KEYS,
  ...LATER_KERNEL_KEYS.filter((key) => !ON_BY_DEFAULT.has(key)),
];

const KERNEL_KEY_SET: ReadonlySet<string> = new Set(LATER_KERNEL_KEYS);
const isKernelKey = (key: LaterKey): key is KernelKey =>
  KERNEL_KEY_SET.has(key);

/** The features that wait for kernel `key`, for its failure's report. */
function featuresOf(key: KernelKey): KernelFeature[] {
  return (Object.keys(KERNEL_FEATURES) as KernelFeature[]).filter((feature) =>
    (KERNEL_FEATURES[feature] as readonly KernelKey[]).includes(key),
  );
}

/**
 * One of the engine's own surface pipelines (`SurfacePipelines`) read before
 * it is made, or after it failed: a draw that needs it must wait, or never
 * draw (`Pipelines.surfaceState`).
 */
function notMade(key: LaterKey, failed: boolean): never {
  throw new Error(
    failed
      ? `[cesium/next] the engine's ${key} pipeline failed (reported in the engine's errors): a draw asked for it without checking (Pipelines.surfaceState, featureState)`
      : `[cesium/next] the engine's ${key} pipeline is still compiling: a draw asked for it without waiting (Pipelines.surfaceState, featureState)`,
  );
}

export interface Pipelines extends SurfacePipelines {
  viewLayout: GPUBindGroupLayout;
  cullWorldLayout: GPUBindGroupLayout;
  /** The point cull's group 1: records, transforms, indirect arguments. */
  cullPointWorldLayout: GPUBindGroupLayout;
  /** The patch dice's group 1: records, draw items, indirect arguments. */
  cullPatchWorldLayout: GPUBindGroupLayout;
  /** The dice's group 2, a patch draw's: its parameters, the slab's arena, its chunks. */
  patchDiceLayout: GPUBindGroupLayout;
  drawWorldLayout: GPUBindGroupLayout;
  textureSetLayout: GPUBindGroupLayout;
  /** Per-record cull and compaction. */
  cullRecords: GPUComputePipeline;
  /** Per-instance cull and compaction (instanced records). */
  cullInstances: GPUComputePipeline;
  /** Per-batch indirect args. */
  writeDrawArgs: GPUComputePipeline;
  /**
   * Two-phase occlusion culling (cull.slang, render/view/occlusionCull.ts):
   * the view's own cull, testing what the frustum keeps against its last
   * depth pyramid; both sets of arguments; and the second phase, the listed
   * items against this tick's pyramid. Group 2: `occlusionCullLayout`.
   */
  cullRecordsOccluded: GPUComputePipeline;
  cullInstancesOccluded: GPUComputePipeline;
  writeDrawArgsOccluded: GPUComputePipeline;
  retestOccluded: GPUComputePipeline;
  /** The occlusion cull's group 2: its uniforms and the view's pyramid. */
  occlusionCullLayout: GPUBindGroupLayout;
  /**
   * A patch draw's per-view dice into its chunks, then its draw arguments
   * (dice.slang); group 0 the view, 1 `cullPatchWorldLayout`, 2 the draw's.
   */
  dicePatches: GPUComputePipeline;
  writePatchArgs: GPUComputePipeline;
  /**
   * Point draws' per-view cull into their lists and their indirect args
   * (pointCull.slang, with the default style: no splats); group 2 of their
   * pipelines (group 3: a style's uniforms, vector/PointCuller.ts).
   */
  pointCullLayout: GPUBindGroupLayout;
  cullPoints: GPUComputePipeline;
  writePointArgs: GPUComputePipeline;
  /** Point splats into the opaque pass (splat.slang) and its group 1. */
  splatLayout: GPUBindGroupLayout;
  splatResolve: GPURenderPipeline;
  /**
   * The pick window's splats (splat.slang `fsPick`), on a context with the
   * pick window's switch on (scene/pickWindow.ts): made with the context,
   * undefined until then and on a context without the switch.
   */
  splatPick(): GPURenderPipeline | undefined;
  /**
   * A custom shader's pipelines from its stages' WGSL, one by key; rejects
   * with the compiler's messages.
   */
  surface(
    shader: CustomShader | undefined,
    route?: RouteVariant,
  ): Promise<(key: PipelineKey) => Promise<GPURenderPipeline>>;
  /**
   * The engine's own pipeline `key` with the clip test on, for a view
   * that has clips: made when first asked for (a pipeline a page's
   * content doesn't use is never made), and undefined until it is, when
   * `ready` is called once (the world records its bundles again). Until
   * then the unclipped one draws.
   */
  clippedPipeline(
    key: SurfaceKey,
    ready: () => void,
  ): GPURenderPipeline | undefined;
  /** Whether the engine's clipped pipeline `key` is still to come: asked for, neither made nor failed. */
  clippedPending(key: SurfaceKey): boolean;
  /**
   * Makes every clipped pipeline now, for a page that must not show a frame
   * uncut: the pick window's own (`WINDOW_ONLY_KEYS`) only with its switch on.
   */
  warmClipped(): Promise<void>;
  /**
   * Where the engine's own pipelines `keys` are, the one place a draw waits
   * for one by name (CS-1711). Those a first frame draws with
   * (`FIRST_SURFACE_KEYS`) are made with the context; the rest
   * (`LATER_SURFACE_KEYS`, and the kernels of `KERNEL_FEATURES` a batch's
   * kind needs) compile after it. "waiting" while one still compiles, or is
   * still to start (it starts now): `ready` is then called once when it
   * settles (made or failed). "failed" if one failed: it was reported
   * through the engine's errors, and the draws that need it are never
   * drawn. Else "made".
   */
  surfaceState(keys: Iterable<LaterKey>, ready: () => void): LaterState;
  /**
   * Where a feature's kernels are (`KERNEL_FEATURES`, CS-1720), the one
   * place a pass waits for them by name: as `surfaceState`. With `demand`
   * (the default) a kernel still to start starts now, for a feature on
   * before the round's turn.
   */
  featureState(
    feature: KernelFeature,
    ready: () => void,
    demand?: boolean,
  ): LaterState;
  /** Whether a feature's kernels are all made. Asks for nothing. */
  kernelsMade(feature: KernelFeature): boolean;
  /**
   * Whether every later pipeline was made: nothing waits, and nothing is
   * held for a failure. False for good once one has failed.
   */
  laterAllMade(): boolean;
  /** Settles when every later pipeline has, made or failed. */
  laterSettled(): Promise<void>;
  /**
   * Starts the later round's compiles not started yet. The engine calls it
   * once the content workers answer, or after a bound (`Engine.create`,
   * `startAfter`); until then a pipeline starts when something asks for it.
   */
  startLater(): void;
  /**
   * Resolves once every later pipeline is made, the context's kernels
   * among them, so not before the round starts; rejects at the first that
   * fails (with its "pipeline" error's message), or on a lost device or a
   * destroyed engine, started or not (`LaterPipelines.made`,
   * `Engine.pipelinesReady`). This context's: a context made again has its
   * own.
   */
  laterMade(): Promise<void>;
  /**
   * The engine is destroyed: the later round ends at once (`LaterPipelines.
   * destroy`): `laterMade` rejects with an `AbortError` if it hasn't
   * settled, and nothing more compiles.
   */
  endLater(): void;
  /**
   * A custom shader's group-2 layout: the texture set's and its uniforms'
   * (uniforms.ts); undefined without uniforms.
   */
  setLayout(shader: CustomShader): GPUBindGroupLayout | undefined;
  /**
   * The opaque pass draws its depth first (`depth`); false with an
   * override shader, which may not compute the same depths.
   */
  depthPrepass: boolean;
  /** Ambient occlusion (`ao.slang`): the horizon search, then the blur. */
  aoTrace: GPUComputePipeline;
  aoDenoise: GPUComputePipeline;
  present: GPURenderPipeline;
  /**
   * With FXAA (View.fxaa): the present pass into an encoded 8-bit image,
   * then FXAA from it into the target (`fxaa.slang`).
   */
  presentLdr: GPURenderPipeline;
  /** What a chain of post stages adds, made when first asked for. */
  chain(): Promise<ChainPipelines>;
  /** What glare adds, made when first asked for. */
  glare(): Promise<GlarePipelines>;
  fxaa: GPURenderPipeline;
  /** FXAA's group 0, which the copy after a display stage shares (`fxaa` compiles later). */
  fxaaGroupLayout: GPUBindGroupLayout;
  overlay: GPURenderPipeline;
  overlayLayout: GPUBindGroupLayout;
  pick: GPUComputePipeline;
  /**
   * The pick variant's readback: `pickGather` (shaders/pickDomain.slang)
   * reads the middle pixel of its targets; `pickTriangle` (raycast.slang,
   * which reads triangles), run for each slab, adds the hit triangle's
   * stored positions.
   */
  pickGather: GPUComputePipeline;
  pickTriangle: GPUComputePipeline;
  /** Scatter upload of table entries (`scatter.slang`). */
  scatter: GPUComputePipeline;
  scatterLayout: GPUBindGroupLayout;
  /** Rays against draw geometry (`World.castRays`, `raycast.slang`). */
  raycast: GPUComputePipeline;
  /** The feature slots of rays' nearest hits, after `raycast` (`rayFeature`). */
  raycastFeature: GPUComputePipeline;
  /** Average log luminance for automatic exposure (`meter.slang`). */
  meter: GPUComputePipeline;
  /** The eye's local adaptation map (`adapt.slang`): reduce, then blur. */
  adaptReduce: GPUComputePipeline;
  adaptBlur: GPUComputePipeline;
  /** Point and spot lights into the view's froxels (`lights.slang`). */
  lightsAssign: GPUComputePipeline;
  /** The nearest and farthest surface a view shows (`depthRange.slang`). */
  depthRange: GPUComputePipeline;
  /**
   * The depth pyramid a view's tile queries test against (`hzb.slang`): its
   * first level from the multisampled depth, or from the ambient-occlusion
   * prepass's single-sampled depth (`hzbLevel0Pixels`), then each from the
   * one before; and the queries (`occlusionQuery.slang`).
   */
  hzbLevel0: GPUComputePipeline;
  hzbLevel0Pixels: GPUComputePipeline;
  hzbReduce: GPUComputePipeline;
  occlusionQuery: GPUComputePipeline;
  /** The translucent passes' group 3 (`SurfacePipelines.translucent*`). */
  translucentLayout: GPUBindGroupLayout;
  /**
   * "exact": each pixel's list sorted and blended (composite.slang
   * `sortLists`), into the accumulation targets the moments use.
   */
  translucentSort: GPUComputePipeline;
  /** Either way's layers over the opaque pass's targets (composite.slang). */
  compositeExact: GPURenderPipeline;
  compositeMoments: GPURenderPipeline;
  /**
   * The section caps (`View.clipCaps`): the parity pass's pipeline of a kind
   * of draw (surface.slang `capParityFs` and its two), made when first asked
   * for, undefined until it is (`ready` is then called once). Bound as the
   * opaque layout's: the content's own groups.
   */
  capParity(
    kind: CapParityKind,
    ready: () => void,
  ): GPURenderPipeline | undefined;
  /** Whether a parity pipeline is still to come. */
  capParityPending(kind: CapParityKind): boolean;
  /** The same for a draw under a compiled route: the engine's stages with the route's vertex stage. */
  capParityRouted(
    kind: CapParityKind,
    route: RouteVariant,
    ready: () => void,
  ): GPURenderPipeline | undefined;
  capParityRoutedPending(kind: CapParityKind, route: RouteVariant): boolean;
  /**
   * The cap pass's pipeline (sectionCap.slang), made when first asked for,
   * with its group 1: the two parity targets as textures.
   */
  sectionCap(ready: () => void): GPURenderPipeline | undefined;
  capLayout: GPUBindGroupLayout;
  /**
   * The moments' targets (absorbance, its moments): 32-bit floats where
   * they blend, else 16-bit; and the bias their precision calls for.
   */
  momentFormats: readonly [GPUTextureFormat, GPUTextureFormat];
  momentBias: number;
  /**
   * "exact": a fragment shader's storage writes run once a covered
   * sample here (the `translucencyLists` path, from gpu/sampleRateProbe.ts),
   * so the lists' pass runs per sample explicitly (surface.slang
   * `fsListSamples`).
   */
  listsPerSample: boolean;
}

export interface Defaults {
  /** 1×1 white, bound wherever a material has no texture. */
  whiteView: GPUTextureView;
  sampler: GPUSampler;
}

/** Device-level state shared by the engine, worlds and views. */
export interface RenderContext {
  device: GPUDevice;
  /** The engine's errors (`Engine.errors`), with what it did about each. */
  errors: EngineErrors;
  /** The engine's paths (src/profile/paths.ts): render code reads these, never the device's facts. */
  paths: Paths;
  /** The device's capacities, which tables and pools grow into (src/gpu/limits.ts). */
  capacities: DeviceCapacities;
  targets: typeof SCENE_TARGETS;
  pipelines: Pipelines;
  /** Custom shaders' pipelines, compiled in the background. */
  shaders: ShaderCache;
  /** Custom shaders' uniforms and textures (`flush` before frames). */
  shaderBindings: ShaderBindings;
  /**
   * GPU resources freed while a tick is recorded, destroyed after its
   * submit (`render`); at once outside a tick.
   */
  destroys: DeferredDestroys;
  /**
   * Wakes the engine's frame loop, which sleeps on demand once nothing
   * changes (`Engine.wake`): worlds and bindings call it on a change.
   */
  wake: () => void;
  /**
   * A feature's kernels a view went without are made (CS-1720): bumps the
   * engine's "kernels" revision (`Revisions`), so every view draws again.
   */
  kernelsMade: () => void;
  /**
   * @internal Makes a world's mirror on the device this context belongs to
   * (`RenderDevice.createWorld`). Set when the engine is made.
   */
  createMirror?: WebGpuDevice["createWorld"];
  /**
   * @internal Runs the df64 center pass's self-test on this context's device,
   * once a device (gpu/centerPassProbe.ts, CS-955), and sets
   * `paths.routeCenters` from its answer. A compiled route hands it the
   * test, plain data from the transform side, when it first needs the pass
   * (scene/world/routes.ts); until it resolves, the path is the CPU's. Set
   * when the engine is made.
   */
  checkRouteCenters?: (test: CenterPassSelfTest) => Promise<void>;
  defaults: Defaults;
  mips: MipGenerator;
  environment: Environment;
  outputFormat: GPUTextureFormat;
  /** Uniform buffer each view's block is copied into before its passes run. */
  currentViewBuffer: GPUBuffer;
  currentViewBindGroup: GPUBindGroup;
  /**
   * The pick window pass's own view block and the view group over it (the
   * same group as `currentViewBindGroup`, with this buffer at 0): the window's
   * camera and window are written here from the pick request, so a pick never
   * copies over `currentViewBuffer` and nothing needs putting back (CS-1667).
   */
  pickViewBuffer: GPUBuffer;
  pickViewBindGroup: GPUBindGroup;
  /**
   * The pick window's switch as the context was made with it
   * (`pickWindowSwitch`, scene/pickWindow.ts; CS-1919): every point and
   * position pick goes through the window, and nothing writes or stores the
   * full-screen ID target. Fixed for the context's life, since its
   * pipelines follow it.
   */
  readonly pickWindow: boolean;
  /**
   * The sun's cascaded shadow maps (scene/shadows.ts): one depth layer per
   * cascade, rewritten for each view before its opaque pass reads them,
   * and the view's `Shadows` uniform, copied in like its block.
   */
  shadowMap: GPUTexture;
  shadowLayers: GPUTextureView[];
  currentShadowsBuffer: GPUBuffer;
  /**
   * Ambient occlusion by pixel, 8 bits each, for the view being drawn
   * (rewritten per view before its opaque pass): up to `AO_MAX_PIXELS`.
   */
  aoBuffer: GPUBuffer;
  /**
   * The view's point and spot lights (scene/lights.ts, copied in per view
   * before its opaque pass), and the group that sorts them into its
   * froxels (`lightsAssign`).
   */
  lightBuffer: GPUBuffer;
  lightAssignGroup: GPUBindGroup;
  /**
   * The view's clip table (scene/world/clips.ts `packClipTable`, copied in
   * per view before its passes, as the view block is), bound in the view
   * group at 17. Read only by the clipped pipelines (`clipsOn`).
   */
  currentClipBuffer: GPUBuffer;
  /**
   * The view bind group for drawing into the shadow maps: the same, with
   * a placeholder where the maps are bound (a texture can't be read and
   * drawn into in one pass).
   */
  shadowViewBindGroup: GPUBindGroup;
}

/**
 * Complete WGSL modules that replace the built-in shaders, e.g. output of the
 * Slang toolchain. They must keep the built-in bind group layouts and entry
 * point names (`vs`/`fs` for opaque; `cullRecords`, `cullInstances` and
 * `writeDrawArgs` for cull).
 */
export interface ShaderOverrides {
  opaque?: string;
  cull?: string;
  /**
   * How the surface shaders are composed with run-time code (docs/design/shaders.md,
   * step 5). Default `WgslLinker`: checked units joined.
   */
  linker?: Linker;
}

/** What the sky's textures and buffers give the render context's view bind groups. */
export interface SkyBindings {
  sunLight: GPUTextureView;
  /** In-scatter, then transmittance, along depth (Sky.aerialVolume). */
  aerialVolume: GPUTextureView;
  /** In-scatter (layer 0) and transmittance (layer 1). */
  aerialScreen: GPUTextureView;
  air: GPUBuffer;
  airTransmittance: GPUTextureView;
  airScattering: GPUTextureView;
}

/**
 * The device's choices as the render context needs them while the startup
 * probes still run. `moments` follows the device's facts alone, so it is
 * known at once; the paths include the probes' answers (`translucencyLists`
 * reads the sample-rate probe), so they arrive when the probes have run.
 */
export interface StartupChoices {
  readonly moments: DeviceChoices["moments"];
  readonly paths: Promise<DeviceChoices["paths"]>;
}

/**
 * Makes the render context. Everything compiles in one concurrent round:
 * the engine's pipelines, the IBL kernels and the mip generator for the
 * formats glTF textures use. A pipeline waits on something outside the
 * round only where it uses that thing's result: the four translucency-list
 * pipelines wait on the sample-rate probe (`choices.paths`), and the view
 * bind groups wait on the sky's textures (`skyBindings`), which are views of
 * resources the sky makes, so they never hold a compile back.
 */
export async function createRenderContext(
  device: GPUDevice,
  choices: StartupChoices,
  outputFormat: GPUTextureFormat,
  skyBindings: SkyBindings | PromiseLike<SkyBindings>,
  overrides: ShaderOverrides = {},
  /** The engine's errors, kept by a context made again after a lost device. */
  errors: EngineErrors = new EngineErrors(),
): Promise<RenderContext> {
  const mips = new MipGenerator(device);
  // Read once: the pipelines follow it (scene/pickWindow.ts).
  const pickWindow = pickWindowSwitch.on;
  const [{ pipelines, armLater }, environment, found, sky] = await Promise.all([
    createPipelines(device, choices, outputFormat, overrides, pickWindow),
    Environment.create(device),
    choices.paths,
    skyBindings,
    mips.prepare("rgba8unorm"),
    mips.prepare("rgba8unorm-srgb"),
  ]);
  const currentViewBuffer = device.createBuffer({
    label: "currentView",
    size: VIEW_SIZE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const pickViewBuffer = device.createBuffer({
    label: "pickView",
    size: VIEW_SIZE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  environment.setSky();
  const shadowMap = device.createTexture({
    label: "shadowMap",
    size: [SHADOW_SIZE, SHADOW_SIZE, SHADOW_CASCADES],
    format: "depth32float",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const shadowPlaceholder = device.createTexture({
    label: "shadowMap.placeholder",
    size: [1, 1, 1],
    format: "depth32float",
    usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const aoBuffer = device.createBuffer({
    label: "ambientOcclusion",
    size: AO_MAX_PIXELS,
    usage: GPUBufferUsage.STORAGE,
  });
  // The lights (written by the CPU), then their froxels' lists (written by
  // lights.assign): one buffer, one binding (common.slang `LightHeader`).
  const lightBuffer = device.createBuffer({
    label: "currentLights",
    size: LIGHTS_SIZE + CLUSTERS_SIZE,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const currentShadowsBuffer = device.createBuffer({
    label: "currentShadows",
    size: SHADOWS_SIZE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const currentClipBuffer = device.createBuffer({
    label: "currentClips",
    size: CLIP_TABLE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  // Reverse-Z: a receiver is lit where it is at least as near the sun as
  // the nearest caster.
  const shadowSampler = device.createSampler({
    label: "shadow",
    magFilter: "linear",
    minFilter: "linear",
    compare: "greater-equal",
  });
  const viewEntries = (
    shadows: GPUTextureView,
    block: GPUBuffer = currentViewBuffer,
  ): GPUBindGroupEntry[] => [
    { binding: 0, resource: { buffer: block } },
    { binding: 1, resource: environment.specularView },
    { binding: 2, resource: environment.sampler },
    { binding: 3, resource: environment.brdfView },
    { binding: 4, resource: { buffer: environment.shBuffer } },
    { binding: 5, resource: sky.sunLight },
    { binding: 6, resource: environment.irradianceView },
    { binding: 7, resource: sky.aerialVolume },
    { binding: 9, resource: { buffer: sky.air } },
    { binding: 10, resource: sky.airTransmittance },
    { binding: 11, resource: sky.airScattering },
    { binding: 12, resource: { buffer: currentShadowsBuffer } },
    { binding: 13, resource: shadows },
    { binding: 14, resource: shadowSampler },
    { binding: 15, resource: { buffer: aoBuffer } },
    { binding: 16, resource: sky.aerialScreen },
    { binding: 17, resource: { buffer: currentClipBuffer } },
    { binding: 18, resource: { buffer: lightBuffer } },
  ];
  const shadowViewBindGroup = device.createBindGroup({
    label: "currentView.shadowCasters",
    layout: pipelines.viewLayout,
    entries: viewEntries(
      shadowPlaceholder.createView({ dimension: "2d-array" }),
    ),
  });
  const currentViewBindGroup = device.createBindGroup({
    label: "currentView",
    layout: pipelines.viewLayout,
    entries: viewEntries(shadowMap.createView({ dimension: "2d-array" })),
  });
  const pickViewBindGroup = device.createBindGroup({
    label: "pickView",
    layout: pipelines.viewLayout,
    entries: viewEntries(
      shadowMap.createView({ dimension: "2d-array" }),
      pickViewBuffer,
    ),
  });
  const white = device.createTexture({
    label: "default.white",
    size: [1, 1],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture: white },
    new Uint8Array([255, 255, 255, 255]),
    {},
    [1, 1],
  );
  const whiteView = white.createView();
  // Every pipeline of the first round is made: the later ones are armed
  // now, after it, so none of them competes with it (CS-1711). They start
  // once the content workers answer, or after a bound (`Engine.create`,
  // CS-1720), or one by one as something asks for it first. They belong to
  // this context: a context made again after a lost device arms its own,
  // and the engine starts them at once (CS-1645). The loss is heard from
  // here, before any of them is asked for; a failure is reported a task
  // after it (`LaterPipelines`).
  armLater((message) => errors.report("pipeline", message), device.lost);
  // The realm's list: render begins it around each tick.
  const destroys = gpuDestroys;
  return {
    device,
    errors,
    paths: found,
    capacities: deviceCapacities(device),
    targets: SCENE_TARGETS,
    pipelines,
    shaders: new ShaderCache(
      (shader, route) => pipelines.surface(shader, route),
      errors,
      pickWindow,
    ),
    shaderBindings: new ShaderBindings(device, { whiteView }, mips, destroys),
    destroys,
    wake: () => {},
    kernelsMade: () => {},
    defaults: {
      whiteView,
      sampler: device.createSampler({
        label: "default",
        magFilter: "linear",
        minFilter: "linear",
        mipmapFilter: "linear",
        addressModeU: "repeat",
        addressModeV: "repeat",
      }),
    },
    mips,
    environment,
    outputFormat,
    currentViewBuffer,
    currentViewBindGroup,
    pickViewBuffer,
    pickViewBindGroup,
    pickWindow,
    shadowMap,
    shadowLayers: Array.from({ length: SHADOW_CASCADES }, (_, layer) =>
      shadowMap.createView({
        dimension: "2d",
        baseArrayLayer: layer,
        arrayLayerCount: 1,
      }),
    ),
    currentShadowsBuffer,
    aoBuffer,
    lightBuffer,
    currentClipBuffer,
    lightAssignGroup: device.createBindGroup({
      label: "lights.assign",
      layout: pipelines.lightsAssign.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: lightBuffer } }],
    }),
    shadowViewBindGroup,
  };
}

/**
 * The largest view (in pixels) ambient occlusion covers: one byte each in
 * one buffer (16 MB, 4096 × 4096); larger views go without.
 */
export const AO_MAX_PIXELS = 4096 * 4096;

function storage(
  binding: number,
  readOnly: boolean,
  visibility: number,
): GPUBindGroupLayoutEntry {
  return {
    binding,
    visibility,
    buffer: { type: readOnly ? "read-only-storage" : "storage" },
  };
}

async function createPipelines(
  device: GPUDevice,
  choices: StartupChoices,
  outputFormat: GPUTextureFormat,
  overrides: ShaderOverrides,
  pickWindow = false,
): Promise<{
  pipelines: Pipelines;
  /**
   * Arms the later round (`LATER_SURFACE_KEYS`, `LATER_KERNEL_KEYS`): after
   * every first-round pipeline is made. Nothing compiles until it starts.
   */
  armLater: (report: LaterReport, lost: PromiseLike<LaterLoss>) => void;
}> {
  const { VERTEX, FRAGMENT, COMPUTE } = GPUShaderStage;
  const moments32 = choices.moments === "moments32";
  // The startup probe's answer. Only the four translucency-list pipelines
  // wait on it (`translucentList` and its three siblings: their entry point
  // differs by this path); every other pipeline compiles beside the probe.
  const perSample = choices.paths.then(
    (found) => found.translucencyLists === "per-sample",
  );
  // The opaque pass's targets as its pipelines write them. With the pick
  // window's switch on, none writes the ID target (`ID_TARGET`): the pass
  // stores nothing in it, and picks draw the window (scene/pickWindow.ts).
  const sceneTarget = (
    format: GPUTextureFormat,
    index: number,
  ): GPUColorTargetState =>
    index === ID_TARGET && pickWindow ? { format, writeMask: 0 } : { format };
  const sceneTargets = (): GPUColorTargetState[] =>
    SCENE_TARGETS.colorFormats.map(sceneTarget);
  const viewLayout = device.createBindGroupLayout({
    label: "view",
    entries: [
      {
        binding: 0,
        visibility: VERTEX | FRAGMENT | COMPUTE,
        buffer: { type: "uniform" },
      },
      // Image-based lighting: prefiltered specular cube, its sampler, the
      // split-sum BRDF table and the irradiance SH.
      { binding: 1, visibility: FRAGMENT, texture: { viewDimension: "cube" } },
      {
        binding: 2,
        visibility: VERTEX | FRAGMENT,
        sampler: { type: "filtering" },
      },
      { binding: 3, visibility: FRAGMENT, texture: {} },
      { binding: 4, visibility: FRAGMENT, buffer: { type: "uniform" } },
      // The sun's light through the atmosphere (atmosphere/Sky.ts).
      { binding: 5, visibility: FRAGMENT, texture: {} },
      // Diffuse irradiance by normal (the environment's irradiance cube).
      { binding: 6, visibility: FRAGMENT, texture: { viewDimension: "cube" } },
      // Aerial perspective: in-scatter, then transmittance, along depth
      // (one volume, docs/design/gpu-limits-and-capacities.md).
      { binding: 7, visibility: FRAGMENT, texture: { viewDimension: "3d" } },
      // The air marched per vertex: parameters, then transmittance and
      // multiple-scattering tables (a layer per group of wavelengths).
      { binding: 9, visibility: VERTEX, buffer: { type: "uniform" } },
      {
        binding: 10,
        visibility: VERTEX,
        texture: { viewDimension: "2d-array" },
      },
      {
        binding: 11,
        visibility: VERTEX,
        texture: { viewDimension: "2d-array" },
      },
      // The sun's shadows: the cascades' uniform, maps and comparisons.
      { binding: 12, visibility: FRAGMENT, buffer: { type: "uniform" } },
      {
        binding: 13,
        visibility: FRAGMENT,
        texture: { sampleType: "depth", viewDimension: "2d-array" },
      },
      { binding: 14, visibility: FRAGMENT, sampler: { type: "comparison" } },
      // Ambient occlusion by pixel (ao.slang).
      storage(15, true, FRAGMENT),
      // Aerial perspective from high up, on a screen grid: in-scatter and
      // transmittance as two layers of one array.
      {
        binding: 16,
        visibility: FRAGMENT,
        texture: { viewDimension: "2d-array" },
      },
      // The view's clips (scene/world/clips.ts): the fragment stage's loop
      // over sets and shapes. A fragment-stage storage buffer more: 7 of the
      // base tier's 8 in the opaque layout, 8 in the translucent one.
      storage(17, true, FRAGMENT),
      // Point and spot lights, then their froxels' lists (scene/lights.ts).
      storage(18, true, FRAGMENT),
    ],
  });
  const cullWorldLayout = device.createBindGroupLayout({
    label: "cull.world",
    entries: [
      storage(0, true, COMPUTE), // records
      storage(1, true, COMPUTE), // transforms
      storage(2, true, COMPUTE), // instance table
      storage(3, false, COMPUTE), // draw items
      storage(4, false, COMPUTE), // item list
      // (5: batch counts, now the indirect arguments' instance counts.)
      storage(6, true, COMPUTE), // batches
      // The placements (placement.slang): a placed record's order-0
      // displacement, summed into the item's drawn translation. The eighth
      // storage buffer, the base tier's limit.
      storage(7, true, COMPUTE),
      { binding: 8, visibility: COMPUTE, buffer: { type: "uniform" } },
      storage(9, false, COMPUTE), // indirect args, visible items counted in
    ],
  });
  // The point cull's world tables: only what its kernels read (records,
  // transforms, indirect arguments), so with its own group 2 the compute
  // stage binds 8 storage buffers, not 13 (the base tier, docs/design/gpu-limits-and-capacities.md).
  const cullPointWorldLayout = device.createBindGroupLayout({
    label: "cull.pointWorld",
    entries: [
      storage(0, true, COMPUTE), // records
      storage(1, true, COMPUTE), // transforms
      storage(9, false, COMPUTE), // indirect args
    ],
  });
  // The patch dice's: records, items (its draw's camera-relative matrix)
  // and arguments in group 1, its draw's parameters, arena, chunks and
  // counts in group 2: 6 storage buffers.
  const cullPatchWorldLayout = device.createBindGroupLayout({
    label: "cull.patchWorld",
    entries: [
      storage(0, true, COMPUTE), // records
      storage(3, false, COMPUTE), // draw items
      storage(9, false, COMPUTE), // indirect args
    ],
  });
  const patchDiceLayout = device.createBindGroupLayout({
    label: "cull.patchDice",
    entries: [
      { binding: 0, visibility: COMPUTE, buffer: { type: "uniform" } },
      storage(1, true, COMPUTE), // the slab's arena: spans and control points
      storage(2, false, COMPUTE), // the draw's chunks
      storage(3, false, COMPUTE), // what the dice counted, for readbacks
    ],
  });
  const drawWorldLayout = device.createBindGroupLayout({
    label: "draw.world",
    entries: [
      storage(0, true, VERTEX | FRAGMENT), // records
      storage(1, true, VERTEX), // draw items
      // Vertex streams; fragments read texture properties' blocks.
      storage(2, true, VERTEX | FRAGMENT),
      storage(3, true, FRAGMENT), // materials
      storage(4, true, FRAGMENT), // mixed-LOD clip boxes
      // Globe imagery: the world's composited texture array.
      {
        binding: 5,
        visibility: FRAGMENT,
        texture: { sampleType: "float", viewDimension: "2d-array" },
      },
      { binding: 6, visibility: FRAGMENT, sampler: { type: "filtering" } },
      // Night lights are slices of the same array (globe/SlicePool.ts).
      // Placements (placement.slang, scene/placementTable.ts): parameters
      // and per-draw blocks, read before the custom vertex stage.
      storage(7, true, VERTEX),
      // The slab's indices, for the pick variant's vertex stage to read
      // its own (surface.slang `pickIndices`).
      storage(8, true, VERTEX),
    ],
  });
  const textureSetEntries: GPUBindGroupLayoutEntry[] = [
    ...[0, 1, 2, 3, 4].map((binding) => ({
      binding,
      visibility: FRAGMENT,
      texture: { sampleType: "float" as const },
    })),
    ...[5, 6, 7, 8, 9].map((binding) => ({
      binding,
      visibility: FRAGMENT,
      sampler: { type: "filtering" as const },
    })),
  ];
  // Metadata property textures (read with textureLoad): only in the layouts
  // of custom shaders that read metadata per fragment, so the built-in
  // pipelines don't spend two of the base tier's 16 sampled textures on
  // them (docs/design/gpu-limits-and-capacities.md). Bindless: they become texture references too.
  const propertyTextureEntries: GPUBindGroupLayoutEntry[] = Array.from(
    { length: PROPERTY_TEXTURES },
    (_, k) => ({
      binding: PROPERTY_TEXTURE_BINDING + k,
      visibility: FRAGMENT,
      texture: { sampleType: "float" as const },
    }),
  );
  const textureSetLayout = device.createBindGroupLayout({
    label: "textureSet",
    entries: textureSetEntries,
  });
  // A custom shader's group 2: the texture set's, then its uniforms and
  // textures (uniforms.ts); one per distinct code, none without them.
  const setLayouts = new Map<string, GPUBindGroupLayout | undefined>();
  const setLayout = (shader: CustomShader) => {
    if (setLayouts.has(shader.code)) {
      return setLayouts.get(shader.code);
    }
    const { bytes, textures } = shader.uniformLayout;
    let layout: GPUBindGroupLayout | undefined;
    if (bytes > 0 || textures.length > 0 || shader.readsPropertyTextures) {
      const visibility = VERTEX | FRAGMENT;
      const entries = [
        ...textureSetEntries,
        ...(shader.readsPropertyTextures ? propertyTextureEntries : []),
      ];
      if (bytes > 0) {
        entries.push({
          binding: UNIFORM_BINDING,
          visibility,
          buffer: { type: "uniform" },
        });
      }
      textures.forEach((_, k) => {
        entries.push(
          { binding: textureBinding(k), visibility, texture: {} },
          {
            binding: textureBinding(k) + 1,
            visibility,
            sampler: { type: "filtering" },
          },
        );
      });
      layout = device.createBindGroupLayout({
        label: `${shader.label} textureSet`,
        entries,
      });
    }
    setLayouts.set(shader.code, layout);
    return layout;
  };
  const scatterLayout = device.createBindGroupLayout({
    label: "scatter",
    entries: [
      { binding: 0, visibility: COMPUTE, buffer: { type: "uniform" } },
      storage(1, true, COMPUTE), // indices, then data
      storage(2, false, COMPUTE), // the table
    ],
  });
  // The moments' targets: 32-bit floats where they blend (the profile's
  // `moments32` step), else 16-bit (the zeroth in four channels, a format
  // storage textures may have).
  const momentFormats = moments32
    ? (["r32float", "rgba32float"] as const)
    : (["rgba16float", "rgba16float"] as const);
  // Group 3 adds one sampled texture to the opaque layout's, the opaque
  // depth: the moments are read-only storage textures, which count against
  // their own per-stage limit (4, unused by fragments otherwise), so a
  // custom shader has the same room here as in its opaque layout but one
  // (docs/design/gpu-limits-and-capacities.md). Their format is part of their WGSL type, so their
  // declarations follow `momentFormats` (`momentBindings`).
  const translucentLayout = device.createBindGroupLayout({
    label: "translucent",
    entries: [
      { binding: 0, visibility: FRAGMENT, buffer: { type: "uniform" } },
      storage(1, false, FRAGMENT), // the lists
      {
        binding: 2,
        visibility: FRAGMENT,
        texture: { sampleType: "depth", multisampled: true },
      },
      ...momentFormats.map((format, k) => ({
        binding: 3 + k,
        visibility: FRAGMENT,
        storageTexture: { access: "read-only" as const, format },
      })),
    ],
  });
  // surface.slang's bindings 3 and 4, a unit of their own beside it.
  const momentBindings = [
    `@group(3) @binding(3) var momentsZero: texture_storage_2d<${momentFormats[0]}, read>;`,
    `@group(3) @binding(4) var momentsHigher: texture_storage_2d<${momentFormats[1]}, read>;`,
  ].join("\n");
  // Shared by the present pass's two pipelines (to the target, or to the
  // image FXAA reads).
  const presentLayout = device.createPipelineLayout({
    bindGroupLayouts: [
      device.createBindGroupLayout({
        label: "present",
        entries: [
          { binding: 0, visibility: FRAGMENT, texture: {} },
          { binding: 1, visibility: FRAGMENT, buffer: { type: "uniform" } },
          { binding: 2, visibility: FRAGMENT, texture: {} },
          {
            binding: 3,
            visibility: FRAGMENT,
            texture: { viewDimension: "3d" },
          },
          { binding: 4, visibility: FRAGMENT, sampler: { type: "filtering" } },
        ],
      }),
    ],
  });
  // Shared by FXAA and the copy that takes its place after a display stage.
  const fxaaGroupLayout = device.createBindGroupLayout({
    label: "fxaa",
    entries: [
      { binding: 0, visibility: FRAGMENT, texture: {} },
      { binding: 1, visibility: FRAGMENT, sampler: { type: "filtering" } },
      { binding: 2, visibility: FRAGMENT, buffer: { type: "uniform" } },
    ],
  });
  const fxaaLayout = device.createPipelineLayout({
    bindGroupLayouts: [fxaaGroupLayout],
  });
  const overlayLayout = device.createBindGroupLayout({
    label: "overlay",
    entries: [
      { binding: 0, visibility: FRAGMENT, buffer: { type: "uniform" } },
    ],
  });

  const module = (label: string, ...sources: string[]) =>
    device.createShaderModule({ label, code: sources.join("\n") });
  // A module only the later round's kernels use, made when first asked for
  // (CS-1720): its WGSL isn't parsed while the first round compiles.
  const lazy = <T extends object>(make: () => T): (() => T) => {
    let made: T | undefined;
    return () => (made ??= make());
  };
  const linker = overrides.linker ?? new WgslLinker();
  // The surface shaders as compilation units (docs/design/shaders.md, step 5), linked
  // with a custom shader's or the engine's own stages across the surface
  // boundary.
  // One module draws every surface pass, opaque and translucent: the
  // Slang shaders' (surface.slang), their vertex entry points
  // (surfaceVertex.wgsl: `@invariant`), the moments' bindings for this
  // device's formats, then the stages.
  const surfaceUnits = [
    wgslUnit("surface.slang", surfaceWgsl),
    wgslUnit("surfaceVertex.wgsl", surfaceVertexWgsl),
    wgslUnit("moment bindings", momentBindings),
  ];
  // The engine's own stages: no custom shader.
  const engineStages = wgslUnit("engine stages", DEFAULT_STAGES);
  // The route unit: the engine's own routes nothing; a compiled route's
  // (scene/world/routes.ts) is generated from it.
  const engineRoute = wgslUnit("engine route", NO_ROUTE_WGSL);
  /** The surface units with `stages` and a route unit; throws what stops the link. */
  const surfaceLink = (
    label: string,
    stages: readonly ShaderUnit[],
    boundaries: readonly Boundary[] = [],
    route: ShaderUnit = engineRoute,
  ): LinkedModule =>
    linkChecked(
      {
        label,
        units: [...surfaceUnits, ...stages, route],
        boundaries: [
          SURFACE_BOUNDARY,
          SURFACE_VERTEX_BOUNDARY,
          ROUTE_BOUNDARY,
          ...boundaries,
        ],
      },
      linker,
    );
  const linkedModule = (linked: LinkedModule) =>
    device.createShaderModule({ label: linked.label, code: linked.code });
  const engineSurface = linkedModule(surfaceLink("surface", [engineStages]));
  const opaqueModule =
    overrides.opaque !== undefined
      ? module("opaque (override)", overrides.opaque)
      : engineSurface;
  const cullModule =
    overrides.cull !== undefined
      ? module("cull (override)", overrides.cull)
      : module("cull", cullWgsl);
  const cullLayout = device.createPipelineLayout({
    bindGroupLayouts: [viewLayout, cullWorldLayout],
  });
  // The occlusion cull's kernels are the engine's whatever `overrides.cull` is.
  const occlusionCullModule = lazy(() => module("cull", cullWgsl));
  const occlusionCullLayout = device.createBindGroupLayout({
    label: "cull.occlusion",
    entries: [
      { binding: 0, visibility: COMPUTE, buffer: { type: "uniform" } },
      {
        binding: 1,
        visibility: COMPUTE,
        texture: { sampleType: "unfilterable-float" },
      },
    ],
  });
  const occludedCullLayout = device.createPipelineLayout({
    bindGroupLayouts: [viewLayout, cullWorldLayout, occlusionCullLayout],
  });
  const occludedCull = (entryPoint: string) =>
    device.createComputePipelineAsync({
      label: `cull.${entryPoint}`,
      layout: occludedCullLayout,
      compute: { module: occlusionCullModule(), entryPoint },
    });
  const pointCullLayout = device.createBindGroupLayout({
    label: "cull.points",
    entries: [
      { binding: 0, visibility: COMPUTE, buffer: { type: "uniform" } },
      storage(1, false, COMPUTE), // the vertex arena
      storage(2, false, COMPUTE), // point counts
      storage(3, false, COMPUTE), // splats: depth
      storage(4, false, COMPUTE), // splats: color
      storage(5, false, COMPUTE), // splats: feature
    ],
  });
  // The generic point cull: every point drawn as a quad (no style).
  const pointCullModule = lazy(() =>
    module("cull.points", pointCullWgsl, POINT_STYLE_DEFAULTS),
  );
  const splatLayout = device.createBindGroupLayout({
    label: "splats",
    entries: [
      storage(0, true, FRAGMENT),
      storage(1, true, FRAGMENT),
      storage(2, true, FRAGMENT),
    ],
  });
  // The point kind's pipeline layouts, made through the kernel interface
  // (vector/kernels.ts), which the budget test counts per stage.
  const pointCullPipelineLayout = kindPipelineLayout(
    device,
    "point",
    "cull",
    [viewLayout, cullPointWorldLayout, pointCullLayout],
    "generic",
  );
  const diceLayout = device.createPipelineLayout({
    bindGroupLayouts: [viewLayout, cullPatchWorldLayout, patchDiceLayout],
  });
  const diceModule = lazy(() => module("dice", diceWgsl));
  const opaqueLayout = device.createPipelineLayout({
    bindGroupLayouts: [viewLayout, drawWorldLayout, textureSetLayout],
  });
  // Point sets' expand and cover (`vsPoints`, `fsPoints`) on the same
  // groups: the view, the draw's world tables, the texture set.
  const pointDrawLayout = kindPipelineLayout(
    device,
    "point",
    ["expand", "cover"],
    [viewLayout, drawWorldLayout, textureSetLayout],
  );

  // The vertex stage's instance data: a draw index (one u32 from the batch's
  // slice of the item list, bound at the batch's offset), or for a patch
  // draw a chunk (four u32s) from its own list.
  const instanceBuffers = (patches: boolean): GPUVertexBufferLayout[] => [
    {
      arrayStride: patches ? 16 : 4,
      stepMode: "instance",
      attributes: [
        {
          shaderLocation: 0,
          offset: 0,
          format: patches ? "uint32x4" : "uint32",
        },
      ],
    },
  ];

  // With the depth drawn first, triangles shade where their depth is the
  // pass's (surfaceVertex.wgsl's positions are invariant); lines draw as before.
  const depthPrepass = overrides.opaque === undefined;
  // A compiled route's module with its Jacobian (`opaque`: the shading's
  // normals and tangents) and its twin without (`route.positionUnit`): the
  // passes that draw positions only use the twin, whose vertex stages are a
  // fraction of the code and of the pipelines' compile time (an exact
  // Jacobian is several times its positions').
  const positionModules = new WeakMap<GPUShaderModule, GPUShaderModule>();
  const positionsOf = (shaders: GPUShaderModule) =>
    positionModules.get(shaders) ?? shaders;
  // The surface variants' pipelines. A clipped one (`clipped` in its label,
  // `surfaceBuilder`) is the same stages with the clip test switched on in the
  // module (surface.slang `clipsOn`, pipeline constant 1), made only when a
  // view has clips: the others keep a fragment stage without the test.
  const surfacePipeline = (
    descriptor: GPURenderPipelineDescriptor,
  ): Promise<GPURenderPipeline> =>
    device.createRenderPipelineAsync(
      descriptor.label?.endsWith(CLIPPED_LABEL) && descriptor.fragment
        ? {
            ...descriptor,
            fragment: {
              ...descriptor.fragment,
              constants: { ...descriptor.fragment.constants, 1: 1 },
            },
          }
        : descriptor,
    );
  const opaquePipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    topology: GPUPrimitiveTopology = "triangle-list",
    layout: GPUPipelineLayout = opaqueLayout,
    prepassed = topology === "triangle-list",
    points = false,
    patches = false,
    trimmed = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: topology === "line-list" ? positionsOf(shaders) : shaders,
        // Point sets: six vertices per listed point, the batch's one item.
        // Patch draws: a chunk of cells an instance.
        entryPoint: patches
          ? "vsPatch"
          : points
            ? "vsPoints"
            : topology === "line-list"
              ? "vsLines"
              : "vs",
        buffers: instanceBuffers(patches),
      },
      fragment: {
        module: topology === "line-list" ? positionsOf(shaders) : shaders,
        // Point sets: their symbols' coverage as the sample mask. Trimmed
        // patch faces: the trim test (surface.slang `fsTrimmed`).
        entryPoint: points ? "fsPoints" : trimmed ? "fsTrimmed" : "fs",
        // Cutouts were decided per sample by the depth (`depthCoverageFs`).
        ...(depthPrepass && prepassed
          ? { constants: { 0: 1 } } // surface.slang `cutOutInDepth`, by its id
          : {}),
        targets: sceneTargets(),
      },
      primitive: { topology, cullMode, frontFace: "ccw" },
      depthStencil:
        depthPrepass && prepassed
          ? {
              format: SCENE_TARGETS.depthFormat,
              depthWriteEnabled: false,
              depthCompare: "equal",
            }
          : {
              format: SCENE_TARGETS.depthFormat,
              depthWriteEnabled: true,
              // Lines: a line over a line of the same depth (a selected edge
              // over its drawn one) shows, as the later draw.
              depthCompare:
                topology === "line-list" ? "greater-equal" : "greater",
            },
      multisample: { count: SCENE_TARGETS.sampleCount },
    });
  // The opaque pass's depth: the casters' vertex stage and discards, into
  // the pass's targets (no color written).
  const depthPipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    masked: boolean,
    layout: GPUPipelineLayout = opaqueLayout,
    patches = false,
    trimmed = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: positionsOf(shaders),
        entryPoint: patches ? "vsPatchDepth" : "vsDepth",
        buffers: instanceBuffers(patches),
      },
      fragment: {
        module: positionsOf(shaders),
        entryPoint: masked
          ? "depthCoverageFs"
          : trimmed
            ? "shadowTrimmedFs"
            : patches
              ? "shadowPatchFs"
              : "shadowPlaceholderFs",
        targets: SCENE_TARGETS.colorFormats.map((format) => ({
          format,
          writeMask: 0,
        })),
      },
      primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
      depthStencil: {
        format: SCENE_TARGETS.depthFormat,
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
      // Cutouts' edges antialiased: their alpha picks the samples.
      multisample: {
        count: SCENE_TARGETS.sampleCount,
        alphaToCoverageEnabled: masked,
      },
    });
  // Shadow casters always use the built-in module (an override has no
  // `vsDepth` or `shadowFs`).
  const casterModule =
    overrides.opaque !== undefined ? engineSurface : opaqueModule;
  const shadowPipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    masked: boolean,
    layout: GPUPipelineLayout = opaqueLayout,
    bias = true,
    patches = false,
    trimmed = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: positionsOf(shaders),
        entryPoint: patches ? "vsPatchDepth" : "vsDepth",
        buffers: instanceBuffers(patches),
      },
      // Masked: the material's alpha cutoff and placeholders' clip; else
      // the clip alone (a record turns placeholder without the bundle
      // being recorded again, so every caster checks); a trimmed patch
      // face's adds its trim. Height captures (no bias) keep translucent
      // terrain as ground (`heightFs`).
      fragment: {
        module: positionsOf(shaders),
        entryPoint: masked
          ? bias
            ? "shadowFs"
            : "heightFs"
          : trimmed
            ? "shadowTrimmedFs"
            : patches
              ? "shadowPatchFs"
              : "shadowPlaceholderFs",
        targets: [],
      },
      primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
      depthStencil: {
        format: "depth32float",
        depthWriteEnabled: true,
        depthCompare: "greater",
        // Away from the sun (reverse-Z: smaller), more where the surface
        // slopes away from it; none for height captures.
        // (scene/shadowTuning.ts: development knobs, the defaults -2 and -1.5.)
        depthBias: bias ? casterBiasForPipelines().depthBias : 0,
        depthBiasSlopeScale: bias ? casterBiasForPipelines().slopeBias : 0,
        depthBiasClamp: 0,
      },
    });

  // The pick variant: the opaque pass's vertex stage and discards (the
  // casters' module), into the pick's few-pixel targets, single-sampled.
  // With the pick window's switch on (scene/pickWindow.ts), a blended
  // surface's translucent part is drawn too (surface.slang
  // `pickSeesTranslucent`, by its id, 2): the window draws blended draws
  // on this, the opaque layout. Lines and point sets have variants of their
  // own (`pickLines`, `pickPoints`), made only while the switch is on.
  const pickConstants = pickWindow ? { constants: { 2: 1 } } : {};
  const pickPipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    layout: GPUPipelineLayout = opaqueLayout,
    patches = false,
    trimmed = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: positionsOf(shaders),
        entryPoint: patches ? "vsPatchPick" : "vsPick",
        buffers: instanceBuffers(patches),
      },
      fragment: {
        module: positionsOf(shaders),
        entryPoint: trimmed ? "pickTrimmedFs" : "pickFs",
        ...pickConstants,
        targets: PICK_FORMATS.map((format) => ({ format })),
      },
      primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
      depthStencil: {
        format: PICK_DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
    });
  // The window's lines (`opaqueLines`' variant): the lines' vertex stage,
  // pulled toward the camera as there, and their depth test, so a line over
  // the face it lies on wins as in the opaque pass.
  const pickLinesPipeline = (
    shaders: GPUShaderModule,
    label: string,
    layout: GPUPipelineLayout = opaqueLayout,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: positionsOf(shaders),
        entryPoint: "vsLinesPick",
        buffers: instanceBuffers(false),
      },
      fragment: {
        module: positionsOf(shaders),
        entryPoint: "pickLinesFs",
        ...pickConstants,
        targets: PICK_FORMATS.map((format) => ({ format })),
      },
      primitive: { topology: "line-list", cullMode: "none", frontFace: "ccw" },
      depthStencil: {
        format: PICK_DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "greater-equal",
      },
    });
  // The window's point sets (`opaquePoints`' variant): the same module and
  // layout, the quads of the points the window's cull listed, and the
  // symbol's coverage at the opaque pass's sample 0 (surface.slang
  // `pickPointsFs`).
  const pickPointsPipeline = (
    shaders: GPUShaderModule,
    label: string,
    layout: GPUPipelineLayout,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: shaders,
        entryPoint: "vsPointsPick",
        buffers: instanceBuffers(false),
      },
      fragment: {
        module: shaders,
        entryPoint: "pickPointsFs",
        ...pickConstants,
        targets: PICK_FORMATS.map((format) => ({ format })),
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: PICK_DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
    });

  // The prepass: single-sampled depth and normals, the casters' vertex
  // stage (no aerial perspective) and discards.
  // Translucency: no depth attachment (surface.slang tests the opaque
  // depth itself); the lists' pass multisampled, the moments' single-
  // sampled. Override shaders have no translucent entry points: the
  // built-in module draws them.
  const translucentModule = engineSurface;
  const translucentPipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [
      viewLayout,
      drawWorldLayout,
      textureSetLayout,
      translucentLayout,
    ],
  });
  const added: GPUBlendState = {
    color: { srcFactor: "one", dstFactor: "one" },
    alpha: { srcFactor: "one", dstFactor: "one" },
  };
  const translucentPipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    entryPoint: string,
    targets: GPUColorTargetState[],
    sampleCount = 1,
    layout: GPUPipelineLayout = translucentPipelineLayout,
    patches = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      multisample: { count: sampleCount },
      vertex: {
        module: shaders,
        entryPoint: patches ? "vsPatch" : "vs",
        buffers: instanceBuffers(patches),
      },
      fragment: { module: shaders, entryPoint, targets },
      primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
    });
  // The lists' pass writes no color; its one target is the scene's
  // multisampled one (its fragments' coverage antialiases glass's edges).
  const listTargets: GPUColorTargetState[] = [
    { format: "rgba16float", writeMask: 0 },
  ];
  const momentTargets: GPUColorTargetState[] = momentFormats.map((format) => ({
    format,
    blend: added,
  }));
  const colorTargets: GPUColorTargetState[] = [
    { format: "rgba16float", blend: added },
    { format: "rgba16float", blend: added },
  ];
  // Premultiplied, alpha 1 - T: the scene's light "over" (its alpha, read by
  // no later pass: the meter has read it, meter.slang);
  // the display's color the same, its alpha (the unlit share) times T.
  const over: GPUBlendComponent = {
    srcFactor: "one",
    dstFactor: "one-minus-src-alpha",
  };
  const compositeModule = lazy(() => module("composite", compositeWgsl));
  const compositePipeline = (label: string, entryPoint: string) =>
    device.createRenderPipelineAsync({
      label,
      layout: "auto",
      vertex: { module: compositeModule(), entryPoint: "vs" },
      fragment: {
        module: compositeModule(),
        entryPoint,
        targets: [
          { format: "rgba16float", blend: { color: over, alpha: over } },
          {
            format: "rgba8unorm-srgb",
            blend: {
              color: over,
              alpha: { srcFactor: "zero", dstFactor: "one-minus-src-alpha" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list" },
    });

  const prepassPipeline = (
    shaders: GPUShaderModule,
    label: string,
    cullMode: GPUCullMode,
    layout: GPUPipelineLayout = opaqueLayout,
    patches = false,
    trimmed = false,
  ) =>
    surfacePipeline({
      label,
      layout,
      vertex: {
        module: shaders,
        entryPoint: patches ? "vsPatchDepth" : "vsDepth",
        buffers: instanceBuffers(patches),
      },
      fragment: {
        module: shaders,
        entryPoint: trimmed
          ? "prepassTrimmedFs"
          : patches
            ? "prepassPatchFs"
            : "prepassFs",
        targets: [{ format: "rgba16float" }],
      },
      primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
      depthStencil: {
        format: "depth32float",
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
    });

  // One pipeline of a shader's set by key: from its opaque stages, its
  // casters' (the same but for an override) and its translucent ones (the
  // same module but for an override).
  function surfaceBuilder(
    prefix: string,
    opaque: GPUShaderModule,
    caster: GPUShaderModule,
    translucent: () => GPUShaderModule,
    // A custom shader's with its uniforms (group 2: `setLayout`).
    layouts?: { opaque: GPUPipelineLayout; translucent: GPUPipelineLayout },
    // The clipped variants (`surfacePipeline`).
    clipped = false,
  ): (key: SurfaceKey) => Promise<GPURenderPipeline> {
    const name = (label: string) =>
      `${prefix}${label}${clipped ? CLIPPED_LABEL : ""}`;
    const o = layouts?.opaque;
    const t = layouts?.translucent;
    const tri = "triangle-list";
    const builders: Record<SurfaceKey, () => Promise<GPURenderPipeline>> = {
      opaque: () => opaquePipeline(opaque, name("opaque"), "back", tri, o),
      opaqueDoubleSided: () =>
        opaquePipeline(opaque, name("opaque.doubleSided"), "none", tri, o),
      opaqueLines: () =>
        opaquePipeline(opaque, name("opaque.lines"), "none", "line-list", o),
      // Point sets draw with `caster`'s stages: the built-in ones under a
      // whole-shader override (ShaderOverrides keep `vs`/`fs` only, so the
      // Slang port has no `vsPoints`), the same module otherwise.
      opaquePoints: () =>
        opaquePipeline(
          caster,
          name("opaque.points"),
          "none",
          tri,
          o ?? pointDrawLayout,
          false,
          true,
        ),
      opaqueInstanced: () =>
        opaquePipeline(opaque, name("opaque.instanced"), "back", tri, o, false),
      opaqueInstancedDoubleSided: () =>
        opaquePipeline(
          opaque,
          name("opaque.instanced.doubleSided"),
          "none",
          tri,
          o,
          false,
        ),
      shadow: () => shadowPipeline(caster, name("shadow"), "back", false, o),
      shadowDoubleSided: () =>
        shadowPipeline(caster, name("shadow.doubleSided"), "none", false, o),
      shadowMasked: () =>
        shadowPipeline(caster, name("shadow.masked"), "back", true, o),
      height: () =>
        shadowPipeline(caster, name("height"), "back", false, o, false),
      heightDoubleSided: () =>
        shadowPipeline(
          caster,
          name("height.doubleSided"),
          "none",
          false,
          o,
          false,
        ),
      heightMasked: () =>
        shadowPipeline(caster, name("height.masked"), "back", true, o, false),
      heightMaskedDoubleSided: () =>
        shadowPipeline(
          caster,
          name("height.maskedDoubleSided"),
          "none",
          true,
          o,
          false,
        ),
      shadowMaskedDoubleSided: () =>
        shadowPipeline(
          caster,
          name("shadow.maskedDoubleSided"),
          "none",
          true,
          o,
        ),
      prepass: () => prepassPipeline(caster, name("prepass"), "back", o),
      prepassDoubleSided: () =>
        prepassPipeline(caster, name("prepass.doubleSided"), "none", o),
      // The depth prepass's stages are the casters' (`caster`: built-in
      // under a whole-shader override, which has `vs`/`fs` only).
      depth: () => depthPipeline(caster, name("depth"), "back", false, o),
      depthDoubleSided: () =>
        depthPipeline(caster, name("depth.doubleSided"), "none", false, o),
      depthMasked: () =>
        depthPipeline(caster, name("depth.masked"), "back", true, o),
      depthMaskedDoubleSided: () =>
        depthPipeline(caster, name("depth.maskedDoubleSided"), "none", true, o),
      translucentList: async () =>
        translucentPipeline(
          translucent(),
          name("translucent.list"),
          "back",
          (await perSample) ? "fsListSamples" : "fsList",
          listTargets,
          SCENE_TARGETS.sampleCount,
          t,
        ),
      translucentListDoubleSided: async () =>
        translucentPipeline(
          translucent(),
          name("translucent.list.doubleSided"),
          "none",
          (await perSample) ? "fsListSamples" : "fsList",
          listTargets,
          SCENE_TARGETS.sampleCount,
          t,
        ),
      translucentMoments: () =>
        translucentPipeline(
          translucent(),
          name("translucent.moments"),
          "back",
          "fsMoments",
          momentTargets,
          1,
          t,
        ),
      translucentMomentsDoubleSided: () =>
        translucentPipeline(
          translucent(),
          name("translucent.moments.doubleSided"),
          "none",
          "fsMoments",
          momentTargets,
          1,
          t,
        ),
      translucentColor: () =>
        translucentPipeline(
          translucent(),
          name("translucent.color"),
          "back",
          "fsMomentColor",
          colorTargets,
          1,
          t,
        ),
      translucentColorDoubleSided: () =>
        translucentPipeline(
          translucent(),
          name("translucent.color.doubleSided"),
          "none",
          "fsMomentColor",
          colorTargets,
          1,
          t,
        ),
      // Patch draws in the translucent passes: the chunk vertex stage and
      // the entries with the trim test (`fsPatchList` and the others).
      translucentListPatch: async () =>
        translucentPipeline(
          translucent(),
          name("translucent.list.patch"),
          "back",
          (await perSample) ? "fsPatchListSamples" : "fsPatchList",
          listTargets,
          SCENE_TARGETS.sampleCount,
          t,
          true,
        ),
      translucentListPatchDoubleSided: async () =>
        translucentPipeline(
          translucent(),
          name("translucent.list.patch.doubleSided"),
          "none",
          (await perSample) ? "fsPatchListSamples" : "fsPatchList",
          listTargets,
          SCENE_TARGETS.sampleCount,
          t,
          true,
        ),
      translucentMomentsPatch: () =>
        translucentPipeline(
          translucent(),
          name("translucent.moments.patch"),
          "back",
          "fsPatchMoments",
          momentTargets,
          1,
          t,
          true,
        ),
      translucentMomentsPatchDoubleSided: () =>
        translucentPipeline(
          translucent(),
          name("translucent.moments.patch.doubleSided"),
          "none",
          "fsPatchMoments",
          momentTargets,
          1,
          t,
          true,
        ),
      translucentColorPatch: () =>
        translucentPipeline(
          translucent(),
          name("translucent.color.patch"),
          "back",
          "fsPatchMomentColor",
          colorTargets,
          1,
          t,
          true,
        ),
      translucentColorPatchDoubleSided: () =>
        translucentPipeline(
          translucent(),
          name("translucent.color.patch.doubleSided"),
          "none",
          "fsPatchMomentColor",
          colorTargets,
          1,
          t,
          true,
        ),
      // Patch draws: `caster`'s stages (a whole-shader override has `vs` and
      // `fs` only, as for points); opaque ones shade at the depth's equal.
      opaquePatch: () =>
        opaquePipeline(
          caster,
          name("opaque.patch"),
          "back",
          tri,
          o,
          undefined,
          false,
          true,
        ),
      opaquePatchDoubleSided: () =>
        opaquePipeline(
          caster,
          name("opaque.patch.doubleSided"),
          "none",
          tri,
          o,
          undefined,
          false,
          true,
        ),
      depthPatch: () =>
        depthPipeline(caster, name("depth.patch"), "back", false, o, true),
      depthPatchDoubleSided: () =>
        depthPipeline(
          caster,
          name("depth.patch.doubleSided"),
          "none",
          false,
          o,
          true,
        ),
      shadowPatch: () =>
        shadowPipeline(
          caster,
          name("shadow.patch"),
          "back",
          false,
          o,
          true,
          true,
        ),
      shadowPatchDoubleSided: () =>
        shadowPipeline(
          caster,
          name("shadow.patch.doubleSided"),
          "none",
          false,
          o,
          true,
          true,
        ),
      heightPatch: () =>
        shadowPipeline(
          caster,
          name("height.patch"),
          "back",
          false,
          o,
          false,
          true,
        ),
      heightPatchDoubleSided: () =>
        shadowPipeline(
          caster,
          name("height.patch.doubleSided"),
          "none",
          false,
          o,
          false,
          true,
        ),
      prepassPatch: () =>
        prepassPipeline(caster, name("prepass.patch"), "back", o, true),
      prepassPatchDoubleSided: () =>
        prepassPipeline(
          caster,
          name("prepass.patch.doubleSided"),
          "none",
          o,
          true,
        ),
      // Trimmed patch faces: the same stages with the trim test's fragment
      // entries (`fsTrimmed`, `shadowTrimmedFs`, `prepassTrimmedFs`).
      opaquePatchTrimmed: () =>
        opaquePipeline(
          caster,
          name("opaque.patch.trimmed"),
          "back",
          tri,
          o,
          undefined,
          false,
          true,
          true,
        ),
      opaquePatchTrimmedDoubleSided: () =>
        opaquePipeline(
          caster,
          name("opaque.patch.trimmed.doubleSided"),
          "none",
          tri,
          o,
          undefined,
          false,
          true,
          true,
        ),
      depthPatchTrimmed: () =>
        depthPipeline(
          caster,
          name("depth.patch.trimmed"),
          "back",
          false,
          o,
          true,
          true,
        ),
      depthPatchTrimmedDoubleSided: () =>
        depthPipeline(
          caster,
          name("depth.patch.trimmed.doubleSided"),
          "none",
          false,
          o,
          true,
          true,
        ),
      shadowPatchTrimmed: () =>
        shadowPipeline(
          caster,
          name("shadow.patch.trimmed"),
          "back",
          false,
          o,
          true,
          true,
          true,
        ),
      shadowPatchTrimmedDoubleSided: () =>
        shadowPipeline(
          caster,
          name("shadow.patch.trimmed.doubleSided"),
          "none",
          false,
          o,
          true,
          true,
          true,
        ),
      heightPatchTrimmed: () =>
        shadowPipeline(
          caster,
          name("height.patch.trimmed"),
          "back",
          false,
          o,
          false,
          true,
          true,
        ),
      heightPatchTrimmedDoubleSided: () =>
        shadowPipeline(
          caster,
          name("height.patch.trimmed.doubleSided"),
          "none",
          false,
          o,
          false,
          true,
          true,
        ),
      prepassPatchTrimmed: () =>
        prepassPipeline(
          caster,
          name("prepass.patch.trimmed"),
          "back",
          o,
          true,
          true,
        ),
      prepassPatchTrimmedDoubleSided: () =>
        prepassPipeline(
          caster,
          name("prepass.patch.trimmed.doubleSided"),
          "none",
          o,
          true,
          true,
        ),
      pickSurface: () => pickPipeline(caster, name("pick"), "back", o),
      pickLines: () => pickLinesPipeline(caster, name("pick.lines"), o),
      pickPoints: () =>
        pickPointsPipeline(caster, name("pick.points"), o ?? pointDrawLayout),
      pickSurfaceDoubleSided: () =>
        pickPipeline(caster, name("pick.doubleSided"), "none", o),
      pickSurfacePatch: () =>
        pickPipeline(caster, name("pick.patch"), "back", o, true),
      pickSurfacePatchDoubleSided: () =>
        pickPipeline(caster, name("pick.patch.doubleSided"), "none", o, true),
      pickSurfacePatchTrimmed: () =>
        pickPipeline(caster, name("pick.patch.trimmed"), "back", o, true, true),
      pickSurfacePatchTrimmedDoubleSided: () =>
        pickPipeline(
          caster,
          name("pick.patch.trimmed.doubleSided"),
          "none",
          o,
          true,
          true,
        ),
    };
    return (key) => builders[key]();
  }

  // A custom shader's pipelines, each made when first asked for: its
  // stages in place of the defaults. The compiler's errors first, at their
  // line in the stage's own code. With a compiled route, its vertex stage
  // too (scene/routeVariant.ts); without a shader, the engine's stages.
  const surface = async (
    shader: CustomShader | undefined,
    route?: RouteVariant,
  ): Promise<(key: PipelineKey) => Promise<GPURenderPipeline>> => {
    const label = [shader?.label, route?.label].filter(Boolean).join(" ");
    // The shader's units after the engine's: a name it defines twice, or a
    // stage the boundary wants missing, stops it here, in its own terms.
    const linked = surfaceLink(
      label,
      shader ? shader.units : [engineStages],
      shader?.boundaries ?? [],
      route?.unit,
    );
    // A render feature's shader is checked again on the module's own text,
    // the string the device compiles (render/features/shaderSeam.ts).
    checkLinkedModule(shader, linked);
    // Its errors are reported below, once, not as an uncaptured error too.
    // With the engine's stages, a compiled route's twin without its Jacobian
    // draws the passes that only place vertices (`positionsOf`).
    const leanLinked =
      route && !shader
        ? surfaceLink(
            `${label} positions`,
            [engineStages],
            [],
            route.positionUnit,
          )
        : undefined;
    device.pushErrorScope("validation");
    const opaque = linkedModule(linked);
    const lean = leanLinked && linkedModule(leanLinked);
    void device.popErrorScope();
    const info = await opaque.getCompilationInfo();
    const failure = compileFailure(linked, info.messages);
    if (failure !== undefined) {
      throw new Error(failure);
    }
    if (lean && leanLinked) {
      const leanFailure = compileFailure(
        leanLinked,
        (await lean.getCompilationInfo()).messages,
      );
      if (leanFailure !== undefined) {
        throw new Error(leanFailure);
      }
      positionModules.set(opaque, lean);
    }
    const set = shader && setLayout(shader);
    const layouts = set && {
      opaque: device.createPipelineLayout({
        label: `${label} opaque`,
        bindGroupLayouts: [viewLayout, drawWorldLayout, set],
      }),
      translucent: device.createPipelineLayout({
        label: `${label} translucent`,
        bindGroupLayouts: [viewLayout, drawWorldLayout, set, translucentLayout],
      }),
    };
    const plain = surfaceBuilder(
      `${label} `,
      opaque,
      opaque,
      () => opaque,
      layouts,
    );
    const clipped = surfaceBuilder(
      `${label} `,
      opaque,
      opaque,
      () => opaque,
      layouts,
      true,
    );
    return (key) =>
      isClippedKey(key) ? clipped(unclippedKey(key)) : plain(key);
  };

  // The engine's own set: the opaque stages from `opaqueModule`, the
  // casters' and prepass's from `casterModule` (the same but for an
  // override), translucency from `translucentModule`. What a first frame
  // draws with is made in this round; the rest after it (`later`).
  const engineBuilder = surfaceBuilder(
    "",
    opaqueModule,
    casterModule,
    () => translucentModule,
  );
  // The kernels for features a first frame doesn't show (`KERNEL_FEATURES`,
  // CS-1720): each made when the later round asks for it, its module too.
  const kernelMakers: Record<
    KernelKey,
    () => Promise<GPUComputePipeline | GPURenderPipeline>
  > = {
    cullRecordsOccluded: () => occludedCull("cullRecordsOccluded"),
    cullInstancesOccluded: () => occludedCull("cullInstancesOccluded"),
    writeDrawArgsOccluded: () => occludedCull("writeDrawArgsOccluded"),
    retestOccluded: () => occludedCull("retestOccluded"),
    cullPoints: () =>
      device.createComputePipelineAsync({
        label: "cull.points",
        layout: pointCullPipelineLayout,
        compute: { module: pointCullModule(), entryPoint: "cullPoints" },
      }),
    writePointArgs: () =>
      device.createComputePipelineAsync({
        label: "cull.pointArgs",
        layout: pointCullPipelineLayout,
        compute: { module: pointCullModule(), entryPoint: "writePointArgs" },
      }),
    dicePatches: () =>
      device.createComputePipelineAsync({
        label: "dice.patches",
        layout: diceLayout,
        compute: { module: diceModule(), entryPoint: "dicePatches" },
      }),
    writePatchArgs: () =>
      device.createComputePipelineAsync({
        label: "dice.patchArgs",
        layout: diceLayout,
        compute: { module: diceModule(), entryPoint: "writePatchArgs" },
      }),
    splatResolve: () => {
      const splatModule = module("splats", splatWgsl);
      return device.createRenderPipelineAsync({
        label: "splats",
        layout: device.createPipelineLayout({
          bindGroupLayouts: [viewLayout, splatLayout],
        }),
        vertex: { module: splatModule, entryPoint: "vs" },
        fragment: {
          module: splatModule,
          entryPoint: "fs",
          // The scene's light untouched; the display color over what is
          // drawn by the splat's coverage (premultiplied).
          targets: [
            { format: SCENE_TARGETS.colorFormats[0]!, writeMask: 0 },
            sceneTarget(SCENE_TARGETS.colorFormats[1]!, ID_TARGET),
            {
              format: SCENE_TARGETS.colorFormats[2]!,
              blend: {
                color: {
                  srcFactor: "one",
                  dstFactor: "one-minus-src-alpha",
                },
                alpha: {
                  srcFactor: "one",
                  dstFactor: "one-minus-src-alpha",
                },
              },
            },
          ],
        },
        primitive: { topology: "triangle-list" },
        depthStencil: {
          format: SCENE_TARGETS.depthFormat,
          depthWriteEnabled: true,
          depthCompare: "greater",
        },
        multisample: { count: SCENE_TARGETS.sampleCount },
      });
    },
    aoTrace: () =>
      device.createComputePipelineAsync({
        label: "ao.trace",
        layout: "auto",
        compute: { module: module("ao", aoWgsl), entryPoint: "gtao" },
      }),
    aoDenoise: () =>
      device.createComputePipelineAsync({
        label: "ao.denoise",
        layout: "auto",
        compute: { module: module("ao", aoWgsl), entryPoint: "denoise" },
      }),
    fxaa: () =>
      device.createRenderPipelineAsync({
        label: "fxaa",
        layout: fxaaLayout,
        vertex: { module: module("fxaa", fxaaWgsl), entryPoint: "vs" },
        fragment: {
          module: module("fxaa", fxaaWgsl),
          entryPoint: "fs",
          targets: [{ format: outputFormat }],
        },
        primitive: { topology: "triangle-list" },
      }),
    overlay: () =>
      device.createRenderPipelineAsync({
        label: "overlay",
        layout: device.createPipelineLayout({
          bindGroupLayouts: [viewLayout, overlayLayout],
        }),
        vertex: {
          module: module("overlay", overlayWgsl),
          entryPoint: "vs",
          buffers: [
            {
              arrayStride: 12,
              attributes: [
                { shaderLocation: 0, offset: 0, format: "float32x3" },
              ],
            },
          ],
        },
        fragment: {
          module: module("overlay", overlayWgsl),
          entryPoint: "fs",
          targets: [{ format: outputFormat }],
        },
        primitive: { topology: "line-list" },
      }),
    pick: () =>
      device.createComputePipelineAsync({
        label: "pick",
        layout: "auto",
        compute: { module: module("pick", pickWgsl), entryPoint: "main" },
      }),
    pickGather: () =>
      device.createComputePipelineAsync({
        label: "pickDomain.gather",
        layout: "auto",
        compute: {
          module: module("pickDomain", pickDomainWgsl),
          entryPoint: "gather",
        },
      }),
    pickTriangle: () =>
      device.createComputePipelineAsync({
        label: "pickDomain.triangle",
        layout: "auto",
        compute: {
          module: module("raycast", raycastWgsl),
          entryPoint: "pickTriangle",
        },
      }),
    raycast: () =>
      device.createComputePipelineAsync({
        label: "raycast",
        layout: "auto",
        compute: {
          module: module("raycast", raycastWgsl),
          entryPoint: "main",
        },
      }),
    raycastFeature: () =>
      device.createComputePipelineAsync({
        label: "raycast.feature",
        layout: "auto",
        compute: {
          module: module("raycast", raycastWgsl),
          entryPoint: "rayFeature",
        },
      }),
    translucentSort: () =>
      device.createComputePipelineAsync({
        label: "translucent.sort",
        layout: "auto",
        compute: { module: compositeModule(), entryPoint: "sortLists" },
      }),
    compositeExact: () => compositePipeline("composite.exact", "fsSorted"),
    compositeMoments: () => compositePipeline("composite.moments", "fsMoments"),
    hzbLevel0: () =>
      device.createComputePipelineAsync({
        label: "hzb.level0",
        layout: "auto",
        compute: { module: module("hzb", hzbWgsl), entryPoint: "level0" },
      }),
    hzbLevel0Pixels: () =>
      device.createComputePipelineAsync({
        label: "hzb.level0Pixels",
        layout: "auto",
        compute: {
          module: module("hzb", hzbWgsl),
          entryPoint: "level0Pixels",
        },
      }),
    hzbReduce: () =>
      device.createComputePipelineAsync({
        label: "hzb.reduce",
        layout: "auto",
        compute: { module: module("hzb", hzbWgsl), entryPoint: "reduce" },
      }),
    occlusionQuery: () =>
      device.createComputePipelineAsync({
        label: "occlusionQuery",
        layout: "auto",
        compute: {
          module: module("occlusionQuery", occlusionQueryWgsl),
          entryPoint: "main",
        },
      }),
  };
  const later = new LaterPipelines<
    LaterKey,
    GPURenderPipeline | GPUComputePipeline
  >(
    // The pick window's own keys only while its switch is on.
    pickWindow
      ? LATER_ROUND_ORDER
      : LATER_ROUND_ORDER.filter((key) => !isWindowOnlyKey(key)),
    (key) => (isKernelKey(key) ? kernelMakers[key]() : engineBuilder(key)),
    (key) =>
      isKernelKey(key)
        ? `${featuresOf(key).join(", ")} stay${featuresOf(key).length > 1 ? "" : "s"} off`
        : "the draws that need it are not drawn",
  );

  const [
    cullRecords,
    cullInstances,
    writeDrawArgs,
    firstSurface,
    present,
    presentLdr,
    scatter,
    meter,
    adaptReduce,
    adaptBlur,
    lightsAssign,
    depthRange,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      label: "cull.records",
      layout: cullLayout,
      compute: { module: cullModule, entryPoint: "cullRecords" },
    }),
    device.createComputePipelineAsync({
      label: "cull.instances",
      layout: cullLayout,
      compute: { module: cullModule, entryPoint: "cullInstances" },
    }),
    device.createComputePipelineAsync({
      label: "cull.args",
      layout: cullLayout,
      compute: { module: cullModule, entryPoint: "writeDrawArgs" },
    }),
    Promise.all(FIRST_SURFACE_KEYS.map((key) => engineBuilder(key))),
    device.createRenderPipelineAsync({
      label: "present",
      layout: presentLayout,
      vertex: { module: module("present", presentWgsl), entryPoint: "vs" },
      fragment: {
        module: module("present", presentWgsl),
        entryPoint: "fs",
        targets: [{ format: outputFormat }],
      },
      primitive: { topology: "triangle-list" },
    }),
    device.createRenderPipelineAsync({
      label: "present.ldr",
      layout: presentLayout,
      vertex: { module: module("present", presentWgsl), entryPoint: "vs" },
      fragment: {
        module: module("present", presentWgsl),
        entryPoint: "fs",
        targets: [{ format: "rgba8unorm" }],
      },
      primitive: { topology: "triangle-list" },
    }),
    device.createComputePipelineAsync({
      label: "scatter",
      layout: device.createPipelineLayout({
        bindGroupLayouts: [scatterLayout],
      }),
      compute: { module: module("scatter", scatterWgsl), entryPoint: "main" },
    }),
    device.createComputePipelineAsync({
      label: "meter",
      layout: "auto",
      compute: { module: module("meter", meterWgsl), entryPoint: "main" },
    }),
    device.createComputePipelineAsync({
      label: "adapt.reduce",
      layout: "auto",
      compute: { module: module("adapt", adaptWgsl), entryPoint: "reduce" },
    }),
    device.createComputePipelineAsync({
      label: "adapt.blur",
      layout: "auto",
      compute: { module: module("adapt", adaptWgsl), entryPoint: "blur" },
    }),
    device.createComputePipelineAsync({
      label: "lights.assign",
      layout: "auto",
      compute: {
        module: module("lights", lightsWgsl),
        entryPoint: "assign",
      },
    }),
    device.createComputePipelineAsync({
      label: "depthRange",
      layout: "auto",
      compute: {
        module: module("depthRange", depthRangeWgsl),
        entryPoint: "main",
      },
    }),
  ]);

  let chainPipelines: Promise<ChainPipelines> | undefined;
  const makeChainPipelines = async (): Promise<ChainPipelines> => {
    const split = (
      label: string,
      layout: GPUPipelineLayout,
      source: string,
      entryPoint: string,
      format: GPUTextureFormat,
    ) =>
      device.createRenderPipelineAsync({
        label,
        layout,
        vertex: { module: module(label, source), entryPoint: "vs" },
        fragment: {
          module: module(label, source),
          entryPoint,
          targets: [{ format }],
        },
        primitive: { topology: "triangle-list" },
      });
    const [response, tone, toneLdr, copy] = await Promise.all([
      split(
        "present.response",
        presentLayout,
        presentWgsl,
        "fsResponse",
        "rgba16float",
      ),
      split("present.tone", presentLayout, presentWgsl, "fsTone", outputFormat),
      split(
        "present.tone.ldr",
        presentLayout,
        presentWgsl,
        "fsTone",
        "rgba8unorm",
      ),
      split("present.copy", fxaaLayout, fxaaWgsl, "fsCopy", outputFormat),
    ]);
    return { response, tone, toneLdr, copy };
  };
  let glarePipelines: Promise<GlarePipelines> | undefined;
  const makeGlarePipelines = async (): Promise<GlarePipelines> => {
    const glare = module("glare", glareWgsl);
    const sources = await device.createComputePipelineAsync({
      label: "glare.sources",
      layout: "auto",
      compute: { module: glare, entryPoint: "glareSources" },
    });
    return { sources };
  };
  // The clipped variants of the engine's own set, each made when first asked
  // for (`Pipelines.clippedPipeline`).
  const clippedBuilder = surfaceBuilder(
    "",
    opaqueModule,
    casterModule,
    () => translucentModule,
    undefined,
    true,
  );
  const clippedMade = new Map<SurfaceKey, GPURenderPipeline>();
  const clippedMaking = new Map<SurfaceKey, Promise<void>>();
  const clippedWaiting = new Set<() => void>();
  const clippedFailed = new Set<SurfaceKey>();
  const makeClipped = (key: SurfaceKey): Promise<void> => {
    let making = clippedMaking.get(key);
    if (!making) {
      making = clippedBuilder(key).then(
        (pipeline) => {
          clippedMade.set(key, pipeline);
          const waiting = [...clippedWaiting];
          clippedWaiting.clear();
          for (const ready of waiting) {
            ready();
          }
        },
        (error: unknown) => {
          clippedFailed.add(key);
          const waiting = [...clippedWaiting];
          clippedWaiting.clear();
          for (const ready of waiting) {
            ready();
          }
          console.error(
            `[cesium/next] pipeline: the clipped ${key} pipeline failed: ${error instanceof Error ? error.message : String(error)} (its draws are not clipped in this pass)`,
          );
        },
      );
      clippedMaking.set(key, making);
    }
    return making;
  };

  // The section caps' pipelines (`View.clipCaps`), each made when first asked for.
  const lazily = <K extends string>(
    what: string,
    make: (key: K) => Promise<GPURenderPipeline>,
  ) => {
    const made = new Map<K, GPURenderPipeline>();
    const making = new Set<K>();
    const failed = new Set<K>();
    const waiting = new Set<() => void>();
    const settle = () => {
      const ready = [...waiting];
      waiting.clear();
      for (const call of ready) {
        call();
      }
    };
    return {
      get(key: K, ready: () => void): GPURenderPipeline | undefined {
        const pipeline = made.get(key);
        if (pipeline || failed.has(key)) {
          return pipeline;
        }
        waiting.add(ready);
        if (!making.has(key)) {
          making.add(key);
          make(key).then(
            (p) => {
              made.set(key, p);
              settle();
            },
            (error: unknown) => {
              failed.add(key);
              settle();
              console.error(
                `[cesium/next] pipeline: the ${what} ${key} pipeline failed: ${error instanceof Error ? error.message : String(error)} (section caps are off in its draws)`,
              );
            },
          );
        }
        return undefined;
      },
      pending: (key: K) => !made.has(key) && !failed.has(key),
    };
  };
  // A parity target's blend toggles a channel where a fragment writes 1:
  // src × (1 − dst) + dst × (1 − src), so a pixel's bit is the parity of the
  // fragments that set it, whatever their order.
  const capParityBlend: GPUBlendComponent = {
    srcFactor: "one-minus-dst",
    dstFactor: "one-minus-src",
    operation: "add",
  };
  const capParityTarget: GPUColorTargetState = {
    format: CAP_PARITY_FORMAT,
    blend: { color: capParityBlend, alpha: capParityBlend },
  };
  const capParityPipeline = (
    kind: CapParityKind,
    module: GPUShaderModule,
    label: string,
  ) => {
    const patches = kind !== "mesh";
    return device.createRenderPipelineAsync({
      label,
      layout: opaqueLayout,
      vertex: {
        module,
        entryPoint: patches ? "vsPatchDepth" : "vsDepth",
        buffers: instanceBuffers(patches),
      },
      fragment: {
        module,
        entryPoint:
          kind === "mesh"
            ? "capParityFs"
            : kind === "patch"
              ? "capParityPatchFs"
              : "capParityTrimmedFs",
        targets: [capParityTarget, capParityTarget],
      },
      // Both faces count.
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
        frontFace: "ccw",
      },
    });
  };
  const capParityPipelines = lazily<CapParityKind>("cap parity", (kind) =>
    capParityPipeline(kind, casterModule, `capParity.${kind}`),
  );
  // A compiled route's draws: the engine's stages with the route's vertex stage.
  const capParityRoutes = new Map<
    string,
    { kind: CapParityKind; route: RouteVariant }
  >();
  const capParityRouted = lazily<string>("cap parity", (name) => {
    const { kind, route } = capParityRoutes.get(name)!;
    const linked = surfaceLink(
      `capParity ${route.label}`,
      [engineStages],
      [],
      route.unit,
    );
    return capParityPipeline(kind, linkedModule(linked), `capParity.${name}`);
  });
  const capLayout = device.createBindGroupLayout({
    label: "sectionCap",
    entries: [0, 1].map((binding) => ({
      binding,
      visibility: FRAGMENT,
      texture: { sampleType: "unfilterable-float" as const },
    })),
  });
  const sectionCapPipeline = lazily<"cap">("section cap", () => {
    const capModule = module("sectionCap", sectionCapWgsl);
    return device.createRenderPipelineAsync({
      label: "sectionCap",
      layout: device.createPipelineLayout({
        bindGroupLayouts: [viewLayout, capLayout],
      }),
      vertex: { module: capModule, entryPoint: "vs" },
      fragment: {
        module: capModule,
        entryPoint: "fs",
        // As the point splats: the scene's light untouched, the display color
        // over what is drawn.
        targets: [
          { format: SCENE_TARGETS.colorFormats[0]!, writeMask: 0 },
          sceneTarget(SCENE_TARGETS.colorFormats[1]!, ID_TARGET),
          {
            format: SCENE_TARGETS.colorFormats[2]!,
            blend: {
              color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format: SCENE_TARGETS.depthFormat,
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
      multisample: { count: SCENE_TARGETS.sampleCount },
    });
  });

  // The pick window's splats, only with its switch on (scene/pickWindow.ts).
  let splatPick: GPURenderPipeline | undefined;
  if (pickWindow) {
    const splatModule = module("splats", splatWgsl);
    void device
      .createRenderPipelineAsync({
        label: "splats.pick",
        layout: device.createPipelineLayout({
          bindGroupLayouts: [viewLayout, splatLayout],
        }),
        vertex: { module: splatModule, entryPoint: "vs" },
        fragment: {
          module: splatModule,
          entryPoint: "fsPick",
          targets: PICK_FORMATS.map((format) => ({ format })),
        },
        primitive: { topology: "triangle-list" },
        depthStencil: {
          format: PICK_DEPTH_FORMAT,
          depthWriteEnabled: true,
          depthCompare: "greater",
        },
      })
      .then(
        (made) => {
          splatPick = made;
        },
        (error: unknown) => {
          console.error(
            `[cesium/next] pipeline: the pick window's splats failed: ${error instanceof Error ? error.message : String(error)} (the window draws no splats)`,
          );
        },
      );
  }

  const pipelines: Pipelines = {
    viewLayout,
    cullWorldLayout,
    occlusionCullLayout,
    capLayout,
    capParity: capParityPipelines.get,
    capParityPending: capParityPipelines.pending,
    capParityRouted: (kind, route, ready) => {
      const name = `${kind}|${route.key}`;
      capParityRoutes.set(name, { kind, route });
      return capParityRouted.get(name, ready);
    },
    capParityRoutedPending: (kind, route) =>
      capParityRouted.pending(`${kind}|${route.key}`),
    sectionCap: (ready) => sectionCapPipeline.get("cap", ready),
    cullPointWorldLayout,
    cullPatchWorldLayout,
    patchDiceLayout,
    drawWorldLayout,
    textureSetLayout,
    cullRecords,
    cullInstances,
    writeDrawArgs,
    pointCullLayout,
    splatLayout,
    splatPick: () => splatPick,
    // The later round's kernels are getters, defined below.
    ...({} as Pick<Pipelines, KernelKey>),
    // The first round's; the later ones are getters, defined below.
    ...(Object.fromEntries(
      FIRST_SURFACE_KEYS.map((key, i) => [key, firstSurface[i]!]),
    ) as unknown as SurfacePipelines),
    surface,
    clippedPipeline: (key, ready) => {
      const made = clippedMade.get(key);
      if (made) {
        return made;
      }
      clippedWaiting.add(ready);
      void makeClipped(key);
      return undefined;
    },
    clippedPending: (key) => !clippedMade.has(key) && !clippedFailed.has(key),
    warmClipped: async () => {
      // The pick window's own keys only while its switch is on, as the
      // later round makes them.
      await Promise.all(
        SURFACE_KEYS.filter((key) => pickWindow || !isWindowOnlyKey(key)).map(
          (key) => makeClipped(key),
        ),
      );
    },
    surfaceState: (keys, ready) => later.state(keys, ready),
    featureState: (feature, ready, demand = true) =>
      later.state(KERNEL_FEATURES[feature], ready, demand),
    kernelsMade: (feature) => later.allOf(KERNEL_FEATURES[feature]),
    laterAllMade: () => later.allMade,
    laterSettled: () => later.settled,
    startLater: () => later.start(),
    laterMade: () => later.made,
    endLater: () => later.destroy(),
    setLayout,
    depthPrepass,
    present,
    presentLdr,
    chain: () => (chainPipelines ??= makeChainPipelines()),
    glare: () => (glarePipelines ??= makeGlarePipelines()),
    fxaaGroupLayout,
    overlayLayout,
    scatter,
    scatterLayout,
    meter,
    adaptReduce,
    adaptBlur,
    lightsAssign,
    depthRange,
    translucentLayout,
    momentFormats,
    // Münstermann et al. give 5·10⁻⁷ for four power moments in 32-bit
    // floats; computed in 32-bit floats here, that left a lone layer's
    // reconstruction failing often enough to speckle (5·10⁻⁶: never in
    // 400,000 random stacks of one to four layers). In 16-bit (without
    // their quantization), more.
    momentBias: moments32 ? 5e-6 : 6e-4,
    listsPerSample: await perSample,
  };
  // A later pipeline read before it is made, or after it failed, is a draw
  // that didn't wait: it throws, naming it, rather than draw with nothing.
  for (const key of [...LATER_SURFACE_KEYS, ...LATER_KERNEL_KEYS]) {
    Object.defineProperty(pipelines, key, {
      get: () => later.get(key) ?? notMade(key, later.failed(key)),
      enumerable: false,
      configurable: false,
    });
  }
  return {
    pipelines,
    armLater: (report, lost) => later.arm(report, lost),
  };
}
