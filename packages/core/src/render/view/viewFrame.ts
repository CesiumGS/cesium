// A view's render graph: its targets and its passes, in the order they run.
// Pass order is registration order: FrameGraph has no sort.
import { shownWorld } from "../../scene/shownWorld.ts";
import { strokeLayerPass } from "./strokePasses.ts";
import { FrameGraph, type TextureHandle } from "../FrameGraph.ts";
import { CAP_PARITY_FORMAT, VIEW_SIZE } from "../layout.ts";
import { type ViewFrame, destroyViewFrame } from "./viewFrameData.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import type { PixelRect } from "../../scene/renderTarget.ts";
import {
  shadowsPass,
  heightCapturesPass,
  selectViewPass,
  lightsPass,
  cullPass,
  skyViewPass,
  environmentPass,
  aerialPerspectivePass,
  prepassPassBody,
  ambientOcclusionPass,
  starsPass,
  opaquePassBody,
} from "./scenePasses.ts";
import { translucentPass, compositePassBody } from "./translucentPasses.ts";
import { sectionCapsPass } from "./capPasses.ts";
import { occlusionPass } from "./occlusionPass.ts";
import { occlusionCullPass } from "./occlusionCull.ts";
import {
  meterPass,
  depthRangePass,
  hdrReadbackPass,
  pickPass,
  adaptationPass,
  presentPasses,
} from "./outputPasses.ts";
import type { EngineRaster } from "./engineRaster.ts";
import type { EngineScene } from "../../scene/engineScene.ts";
import {
  ChainSlot,
  type ChainEntry,
  ViewChain,
  chainEntries,
  chainOrder,
  registerPerView,
  registerSlot,
  type ChainView,
} from "../post/chain.ts";
import { PostStage } from "../../scene/postStage.ts";
import { PICK_WINDOW_SWITCH_NAME } from "../../scene/pickWindow.ts";
import { GLARE_RECORDS, glareFor } from "../post/glare.ts";
import {
  featurePassesFor,
  featuresOf,
  type ViewFeaturePasses,
} from "../features/registry.ts";

/** The same pass, later, in the eye's graph under glare. */
const ADAPTATION_AFTER_GLARE = "adaptation";

/** Rasterizer side: a view's targets and passes, in registration order. */
export interface ViewFrameEngine extends Pick<
  Engine,
  | "bodyCamera"
  | "cameras"
  | "ctx"
  | "gpu"
  | "occlusionCulling"
  | "occlusionFeedback"
  | "reportError"
  | "stats"
  | "skyInputs"
  | "tilesets"
  | "viewBit"
  | "views"
> {
  readonly raster: Pick<
    EngineRaster,
    | "adaptData"
    | "adaptSampler"
    | "captures"
    | "cascadeStaging"
    | "commandBuffers"
    | "darkProbe"
    | "depthRanges"
    | "frameNumber"
    | "fxaaData"
    | "fxaaSampler"
    | "glareKernels"
    | "hdrReads"
    | "lightStaging"
    | "listCountPending"
    | "listCounts"
    | "listNodes"
    | "lists"
    | "meters"
    | "occlusionReads"
    | "overlayColor"
    | "overlayResources"
    | "pickDomain"
    | "pickParams"
    | "pickParamsData"
    | "pickReadback"
    | "pickResult"
    | "picks"
    | "queuedPicks"
    | "pool"
    | "presentData"
    | "probes"
    | "shadowStaging"
    | "sky"
    | "timer"
    | "translucentData"
    | "translucentDummies"
    | "viewBlock"
    | "viewCityLight"
    | "viewFrames"
    | "viewStaging"
  >;
  readonly scene: Pick<EngineScene, "revisions">;
}

const NO_FEATURE_PASSES: ViewFeaturePasses = Object.freeze({
  view: undefined,
  scene: Object.freeze([]),
  stages: Object.freeze([]),
});

/** A view's passes from render features, and what they were asked with. */
interface FeaturePlan {
  /** Its world's feature slot, and the slot's revision then. */
  readonly slot: object;
  readonly revision: number;
  /** The view's own stages it was checked against (`View.stagesRevision`). */
  readonly stagesRevision: number;
  readonly width: number;
  readonly height: number;
  readonly viewBit: number;
  readonly passes: ViewFeaturePasses;
}

/**
 * Each view's plan, and the post stages its graph was built with, by the
 * view's frame: a frame isn't a node (docs/design/lifetime-and-boundary.md,
 * rule 5), and a rebuilt frame takes its plan over.
 */
const featurePlans = new WeakMap<ViewFrame, FeaturePlan>();
const builtStages = new WeakMap<ViewFrame, readonly ChainEntry[]>();

/**
 * The chain's stages, less those that read the view's IDs while the pick
 * window's switch is on (scene/pickWindow.ts): the opaque pass then writes
 * and stores no ID target, so such a stage would read nothing. Each is
 * refused, reported with the switch's name, and never thrown: the view keeps
 * drawing. A stage that records its own passes (`GraphStage`) declares no
 * reads up front, so it isn't left out here: it is registered, and each of
 * its passes that reads `ChainIo.ids` is reported when it is added
 * (render/post/chain.ts `idReadsReported`), and reads zeros.
 */
function refuseIdReaders(
  engine: ViewFrameEngine,
  entries: readonly ChainEntry[],
): readonly ChainEntry[] {
  if (!engine.ctx.pickWindow) {
    return entries;
  }
  return entries.filter((entry) => {
    if (!(entry instanceof PostStage) || !entry.reads.includes("ids")) {
      return true;
    }
    engine.reportError(
      "resource",
      `Post stage "${entry.name}": it reads the view's IDs ("ids"), which the pick window's switch (${PICK_WINDOW_SWITCH_NAME}) leaves unwritten, and is left out.`,
    );
    return false;
  });
}

/**
 * A view's passes from render features (render/features/registry.ts): its
 * world's features' rows routed first, once a tick, then their passes asked
 * for again when what they register changes, the view's own stages do, or
 * its size does.
 */
function featurePlanFor(
  engine: ViewFrameEngine,
  view: View,
  rect: Readonly<PixelRect>,
  plan: FeaturePlan | undefined,
): { passes: ViewFeaturePasses; plan: FeaturePlan | undefined } {
  const world = shownWorld(view);
  const slot = featuresOf(world);
  if (!slot) {
    return { passes: NO_FEATURE_PASSES, plan: undefined };
  }
  slot.routeRows(engine.raster.frameNumber);
  const viewBit = engine.viewBit(view);
  if (
    plan?.slot === slot &&
    plan.revision === slot.revision &&
    plan.stagesRevision === view.stagesRevision &&
    plan.width === rect.width &&
    plan.height === rect.height &&
    plan.viewBit === viewBit
  ) {
    return { passes: plan.passes, plan };
  }
  const asked = featurePassesFor(engine, world, {
    width: rect.width,
    height: rect.height,
    viewBit,
  });
  // A view's list names each stage once (`checkStageList`). A feature's
  // stage whose name the view's own or an earlier feature's has is left
  // out, reported, and never thrown: the views keep drawing.
  const own = new Set(view.observer.stages.map((stage) => stage.name));
  const taken = new Set(own);
  const stages = asked.stages.filter((stage) => {
    if (!taken.has(stage.name)) {
      taken.add(stage.name);
      return true;
    }
    engine.reportError(
      "resource",
      own.has(stage.name)
        ? `Post stage "${stage.name}": a render feature's stage has the name of one of the view's own, and is left out.`
        : `Post stage "${stage.name}": a render feature's stage has the name of another feature's, and is left out.`,
    );
    return false;
  });
  const passes: ViewFeaturePasses =
    stages.length === asked.stages.length
      ? asked
      : Object.freeze({ ...asked, stages: Object.freeze(stages) });
  return {
    passes,
    plan: {
      slot,
      revision: slot.revision,
      stagesRevision: view.stagesRevision,
      width: rect.width,
      height: rect.height,
      viewBit,
      passes,
    },
  };
}

/**
 * The passes render features have in a view's scene slots, in the order its
 * graph draws them, the stages in its post slots, and what they were told
 * of the view, as of its last tick.
 */
export function viewFeaturePasses(
  engine: Pick<ViewFrameEngine, "raster">,
  view: View,
): ViewFeaturePasses {
  const frame = engine.raster.viewFrames.get(view);
  return (frame && featurePlans.get(frame)?.passes) ?? NO_FEATURE_PASSES;
}

function sameEntries(
  a: readonly ChainEntry[],
  b: readonly ChainEntry[],
): boolean {
  return a.length === b.length && a.every((entry, i) => entry === b[i]);
}

/** The view's frame graph for its current size, built on first use and on resize. */
export function viewFrameFor(
  engine: ViewFrameEngine,
  view: View,
  rect: Readonly<PixelRect>,
): ViewFrame {
  let frame = engine.raster.viewFrames.get(view);
  const { passes: features, plan } = featurePlanFor(
    engine,
    view,
    rect,
    frame && featurePlans.get(frame),
  );
  if (
    !frame ||
    frame.width !== rect.width ||
    frame.height !== rect.height ||
    frame.x !== rect.x ||
    frame.y !== rect.y ||
    frame.stagesRevision !== view.stagesRevision ||
    !sameEntries(builtStages.get(frame) ?? [], features.stages)
  ) {
    if (frame) {
      destroyViewFrame(frame);
      releaseTargets(engine, view, frame);
    }
    frame = buildViewFrame(engine, view, rect, features);
    builtStages.set(frame, features.stages);
    engine.raster.viewFrames.set(view, frame);
  }
  if (plan) {
    featurePlans.set(frame, plan);
  } else {
    featurePlans.delete(frame);
  }
  return frame;
}

/**
 * Frees a view's render targets at its old size when it resizes, unless
 * another view still renders at that size. Without this, a window resize
 * leaves every intermediate size resident until the pool's idle timeout.
 */
function releaseTargets(
  engine: ViewFrameEngine,
  view: View,
  old: ViewFrame,
): void {
  for (const [other, frame] of engine.raster.viewFrames) {
    if (
      other !== view &&
      frame.width === old.width &&
      frame.height === old.height
    ) {
      return;
    }
  }
  for (const desc of old.graph.transientDescs()) {
    engine.raster.pool.purge(desc);
  }
}

/**
 * A view's graph: every pass, in the order it runs, from this one function.
 * Render features' passes take their slots' places in it (`features`;
 * render/features/feature.ts): `opaque` with the opaque pass, `translucent`
 * with the translucent passes, and the post slots' stages after the
 * view's own in the chain. The `ground` and `overlay` slots have no pass
 * yet, and a feature's pass there is refused by name.
 */
function buildViewFrame(
  engine: ViewFrameEngine,
  view: View,
  rect: Readonly<PixelRect>,
  features: ViewFeaturePasses,
): ViewFrame {
  const { device, pipelines, targets } = engine.ctx;
  const { x, y, width, height } = rect;
  const graph = new FrameGraph(engine.raster.pool);
  const attachment = GPUTextureUsage.RENDER_ATTACHMENT;
  const color = graph.createTexture("color.msaa", {
    width,
    height,
    format: "rgba16float",
    sampleCount: targets.sampleCount,
    usage: attachment,
  });
  const resolved = graph.createTexture("color", {
    width,
    height,
    format: "rgba16float",
    // COPY_SRC: `View.readHdr`.
    usage:
      attachment | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  // Display-referred (unlit) color, resolved for the present pass.
  const display = graph.createTexture("display.msaa", {
    width,
    height,
    format: "rgba8unorm-srgb",
    sampleCount: targets.sampleCount,
    usage: attachment,
  });
  const displayResolved = graph.createTexture("display", {
    width,
    height,
    format: "rgba8unorm-srgb",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  // Feature IDs and depth are the view's own, not pooled: what the last
  // frame left in them serves picks while the view is idle, without a
  // render. Read by the pick pass (features, positions).
  const idsTexture = device.createTexture({
    label: "featureId.msaa",
    size: [width, height],
    format: "rg16uint",
    sampleCount: targets.sampleCount,
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  const depthTexture = device.createTexture({
    label: "depth.msaa",
    size: [width, height],
    format: targets.depthFormat,
    sampleCount: targets.sampleCount,
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  const idsView = idsTexture.createView();
  const depthView = depthTexture.createView();
  const ids = graph.importTexture("featureId.msaa", idsView);
  const depth = graph.importTexture("depth.msaa", depthView);
  // Rebound to this frame's target texture before every execute.
  const output = graph.importTexture("output", {} as GPUTextureView);
  // Encoded: what the present pass leaves for FXAA or a display stage, then
  // what FXAA or a copy takes into the view's rectangle of the target.
  const ldr = graph.createTexture("ldr", {
    width,
    height,
    format: "rgba8unorm",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  // Exposed light, between the present pass's halves, for `exposed` stages.
  const response = graph.createTexture("present.response", {
    width,
    height,
    format: "rgba16float",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  // The view's post stages, by slot; a slot with none has no passes.
  const glare = glareFor(engine, view, width, height);
  // The post slots' stages from render features follow the view's own.
  const entries: readonly ChainEntry[] = refuseIdReaders(engine, [
    ...chainEntries(view.observer, glare?.entries),
    ...features.stages,
  ]);
  const stages = chainOrder(entries);
  const chain = new ViewChain({
    scene: new ChainSlot(resolved),
    exposed: new ChainSlot(response),
    display: new ChainSlot(ldr),
  });
  if (glare) {
    chain.share(GLARE_RECORDS, glare.state.sources);
    chain.glare = glare.state.io();
  }
  if (stages.exposed.length + stages.display.length > 0) {
    void engine.ctx.pipelines.chain().then((pipelines) => {
      chain.pipelines = pipelines;
      engine.scene.revisions.bump("kernels");
    });
  }

  const frame: ViewFrame = {
    x,
    y,
    width,
    height,
    graph,
    output,
    slot: 0,
    viewBytes: VIEW_SIZE,
    block: undefined,
    clearTarget: true,
    bundle: undefined,
    bundles: [],
    picks: [],
    seconds: 0,
    ids: idsTexture,
    depth: depthTexture,
    idsView,
    depthView,
    rendered: false,
    presentParams: device.createBuffer({
      label: "presentParams",
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    presentGroup: undefined,
    presentSource: undefined,
    presentDisplay: undefined,
    presentAdaptation: undefined,
    adaptParams: device.createBuffer({
      label: "adaptParams",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    fxaaParams: device.createBuffer({
      label: "fxaaParams",
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    fxaaGroup: undefined,
    fxaaImage: undefined,
    sky: engine.raster.sky.createView(),
    shadowed: false,
    occlusion: undefined,
    cull: undefined,
    splatted: false,
    clipBuffer: undefined,
    clipBytes: 0,
    capFaces: 0,
    clipGhost: undefined,
    ambient: false,
    kernelGaps: new Set(),
    lightCount: 0,
    depthRange: undefined,
    rangePending: false,
    cascadeRange: undefined,
    aoParams: device.createBuffer({
      label: "aoParams",
      size: 112,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    translucent: false,
    translucentParams: device.createBuffer({
      label: "translucentParams",
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    translucentGroups: [],
    chain,
    glare: glare?.state,
    stagesRevision: view.stagesRevision,
    tanY: 1,
  };
  engine.raster.sky.writeWeights(frame.sky);
  graph.addPass(
    "shadows",
    { sideEffect: true },
    shadowsPass(engine, view, frame),
  );

  // Height captures this view draws: ground only, straight down.
  graph.addPass(
    "height-captures",
    { sideEffect: true },
    heightCapturesPass(engine, view),
  );

  graph.addPass(
    "select-view",
    { sideEffect: true },
    selectViewPass(engine, frame),
  );

  // Its point and spot lights into its froxels (lights.slang).
  graph.addPass("lights", { sideEffect: true }, lightsPass(engine, frame));

  graph.addPass("cull", { sideEffect: true }, cullPass(engine, view, frame));

  // Culling by occlusion (occlusionCull.ts): the first phase's depth, its
  // pyramid, and the second phase, before anything draws the culled lists.
  graph.addPass(
    "occlusion-cull",
    { writes: [color, ids, display, depth], sideEffect: true },
    occlusionCullPass(engine, view, frame, { color, ids, display, depth }),
  );

  // The sky around the camera, before the opaque pass draws from it.
  graph.addPass(
    "sky-view",
    { sideEffect: true },
    skyViewPass(engine, view, frame),
  );

  // The view's environment lighting, rebuilt from its sky if due.
  graph.addPass(
    "environment",
    { sideEffect: true },
    environmentPass(engine, view, frame),
  );

  // The air between the camera and the scene, for the opaque pass.
  graph.addPass(
    "aerial-perspective",
    { sideEffect: true },
    aerialPerspectivePass(engine, view, frame),
  );

  // Ambient occlusion: a single-sampled depth and normal prepass of what
  // the view culled, the horizon search, then the blur into the buffer
  // the opaque pass reads.
  const prepassNormal = graph.createTexture("prepass.normal", {
    width,
    height,
    format: "rgba16float",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  const prepassDepth = graph.createTexture("prepass.depth", {
    width,
    height,
    format: "depth32float",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  const rawAo = graph.createTexture("ao.raw", {
    width: Math.ceil(width / 2),
    height: Math.ceil(height / 2),
    format: "r32float",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  graph.addPass(
    "prepass",
    { writes: [prepassNormal, prepassDepth], sideEffect: true },
    prepassPassBody(engine, view, frame, { prepassNormal, prepassDepth }),
  );
  graph.addPass(
    "ambient-occlusion",
    {
      reads: [prepassNormal, prepassDepth],
      writes: [rawAo],
      sideEffect: true,
    },
    ambientOcclusionPass(engine, frame, { prepassNormal, prepassDepth, rawAo }),
  );

  // The stars, splatted as points into a layer the sky reads.
  const starLayer = graph.createTexture("stars", {
    width,
    height,
    format: "rgba16float",
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  graph.addPass(
    "stars",
    { writes: [starLayer] },
    starsPass(engine, view, frame, { starLayer }),
  );

  // The section caps' parity (`View.clipCaps`): single-sampled bits, a face
  // each, of whether the solids' surfaces beyond it are odd in number. Only
  // acquired in a view that has caps.
  const parity = {
    width,
    height,
    format: CAP_PARITY_FORMAT,
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  };
  const capLow = graph.createTexture("caps.low", parity);
  const capHigh = graph.createTexture("caps.high", parity);
  graph.addPass(
    "section-caps",
    { writes: [capLow, capHigh] },
    sectionCapsPass(view, frame, { capLow, capHigh }, engine.raster.timer),
  );

  // The opaque slot: render features' draws whose materials aren't blended
  // only draw here, with the surfaces (`ViewFeaturePasses.scene`).
  graph.addPass(
    "opaque",
    {
      reads: [starLayer, capLow, capHigh],
      writes: [color, resolved, ids, display, displayResolved, depth],
    },
    opaquePassBody(engine, view, frame, {
      starLayer,
      color,
      resolved,
      ids,
      display,
      displayResolved,
      depth,
      capLow,
      capHigh,
    }),
  );

  // Translucent strokes (vector/StrokeSet.ts), each draw blended once into a
  // layer (strokePasses.ts), then put over the opaque pass's resolved
  // targets, ahead of the translucent surfaces.
  const strokeLayer = graph.createTexture("strokes.layer", {
    width,
    height,
    format: "rgba16float",
    sampleCount: targets.sampleCount,
    usage: attachment | GPUTextureUsage.TEXTURE_BINDING,
  });
  graph.addPass(
    "stroke-layer",
    {
      reads: [depth],
      writes: [strokeLayer, resolved, displayResolved],
      sideEffect: true,
    },
    strokeLayerPass(engine, view, frame, {
      layer: strokeLayer,
      resolved,
      displayResolved,
    }),
  );

  // The view's own drawn depth as a pyramid, and the tile boxes selection asked
  // about tested against it (occlusionPass.ts): before translucency, whose
  // blended surfaces block nothing.
  graph.addPass(
    "occlusion",
    { reads: [depth], sideEffect: true },
    occlusionPass(engine, view, frame, { depth }),
  );

  // Translucency (translucent.wgsl): blended surfaces into per-pixel
  // lists ("exact"), or their moments and then their weighted light
  // ("moments"); then composited over the opaque pass's resolved targets
  // (composite.slang), before anything but the meter reads them. The
  // translucent slot: render features' draws whose materials are blended
  // only draw here alone, depth-tested against the opaque pass's depth.
  // Read by the color pass as storage (translucent.wgsl), by the
  // composite as textures.
  const moments =
    attachment |
    GPUTextureUsage.TEXTURE_BINDING |
    GPUTextureUsage.STORAGE_BINDING;
  const momentsZero = graph.createTexture("moments.zero", {
    width,
    height,
    format: pipelines.momentFormats[0],
    usage: moments,
  });
  const momentsHigher = graph.createTexture("moments.higher", {
    width,
    height,
    format: pipelines.momentFormats[1],
    usage: moments,
  });
  // The moments' weighted light, or what "exact" blended (`sortLists`).
  const blended =
    attachment |
    GPUTextureUsage.TEXTURE_BINDING |
    GPUTextureUsage.STORAGE_BINDING;
  const accumulatedLit = graph.createTexture("translucent.lit", {
    width,
    height,
    format: "rgba16float",
    usage: blended,
  });
  const accumulatedUnlit = graph.createTexture("translucent.unlit", {
    width,
    height,
    format: "rgba16float",
    usage: blended,
  });
  graph.addPass(
    "translucent",
    {
      reads: [depth],
      writes: [
        momentsZero,
        momentsHigher,
        accumulatedLit,
        accumulatedUnlit,
        color,
      ],
      sideEffect: true,
    },
    translucentPass(engine, view, frame, {
      color,
      momentsZero,
      momentsHigher,
      accumulatedLit,
      accumulatedUnlit,
    }),
  );
  // The exposure meter, before the composite: it reads the opaque pass's
  // image, whose alpha is the scene's share of each pixel, and puts the
  // layers over it itself (meter.slang). No later pass reads scene alpha.
  graph.addPass(
    "meter",
    {
      reads: [resolved, momentsZero, accumulatedLit, accumulatedUnlit],
      sideEffect: true,
    },
    meterPass(engine, view, frame, {
      resolved,
      momentsZero,
      accumulatedLit,
      accumulatedUnlit,
    }),
  );
  graph.addPass(
    "composite",
    {
      reads: [momentsZero, momentsHigher, accumulatedLit, accumulatedUnlit],
      writes: [resolved, displayResolved],
    },
    compositePassBody(engine, view, frame, {
      resolved,
      displayResolved,
      momentsZero,
      accumulatedLit,
      accumulatedUnlit,
    }),
  );

  // The nearest and farthest surface shown, for the next frame's shadow
  // cascades (`writeViewShadows`): read back a frame or so late.
  graph.addPass(
    "depth-range",
    { reads: [depth], sideEffect: true },
    depthRangePass(engine, view, frame, { depth }),
  );

  graph.addPass(
    "hdr-readback",
    { reads: [resolved], sideEffect: true },
    hdrReadbackPass(engine, view, frame, { resolved }),
  );

  graph.addPass(
    "pick",
    // With the pick window's switch on, a pick reads neither: it draws
    // its window (render/view/picks.ts `encodeWindowPick`).
    { reads: engine.ctx.pickWindow ? [] : [ids, depth], sideEffect: true },
    pickPass(engine, view, frame),
  );

  // The eye's local adaptation: a bilateral grid of the image's log
  // luminance, a sixteenth of its size by 16 levels, blurred (adapt.slang).
  const adaptSize = {
    width: Math.ceil(width / 16),
    height: Math.ceil(height / 16),
    depth: 16,
    format: "rgba16float" as const,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  };
  const adaptReduced = graph.createTexture("adapt.reduced", adaptSize);
  const adaptation = graph.createTexture("adapt.map", adaptSize);
  const adaptationBody = (source: TextureHandle | ChainSlot) =>
    adaptationPass(engine, view, frame, {
      resolved: source,
      adaptReduced,
      adaptation,
      adaptSize,
    });
  // The eye adapts to the light that reaches it: with glare, the veil's too. Its grid is
  // read at each pixel's own brightness, so without that the veil's levels are empty,
  // and draw rings. The view's overall adaptation stays the meter's, before glare.
  const eyeOnGlare = !!glare && "eye" in view.observer.exposure;
  if (!eyeOnGlare) {
    graph.addPass(
      "adaptation",
      { reads: [resolved], writes: [adaptReduced, adaptation] },
      adaptationBody(resolved),
    );
  }

  // The chain, after the meter and (but for the eye under glare) the adaptation, so
  // neither sees a stage's result; the HDR readback has read the image by now too
  // (docs/design/custom-post-processing.md).
  const chainView: ChainView = {
    width,
    height,
    depth,
    ids,
    view,
    preExposure: () => view.exposureScale,
    pixelAngle: () => (2 * frame.tanY) / height,
  };
  const { scene, exposed, display: shown } = chain.slots;
  registerPerView(graph, chain, entries, chainView);
  registerSlot(engine, graph, chain, scene!, stages.scene, chainView);
  if (eyeOnGlare) {
    graph.addPass(
      ADAPTATION_AFTER_GLARE,
      { reads: scene!.handles, writes: [adaptReduced, adaptation] },
      adaptationBody(scene!),
    );
  }
  if (glare) {
    graph.addPass(
      "hdr-readback.glare",
      { reads: scene!.handles, sideEffect: true },
      hdrReadbackPass(engine, view, frame, {
        resolved: scene!,
        after: true,
      }),
    );
  }
  const present = presentPasses(engine, view, frame, {
    displayResolved,
    adaptation,
    response,
    output,
    ldr,
  });
  const sceneReads = scene!.handles;
  if (stages.exposed.length > 0) {
    graph.addPass(
      "present.response",
      {
        reads: [...sceneReads, displayResolved, adaptation],
        writes: [response],
      },
      present.response,
    );
    registerSlot(engine, graph, chain, exposed!, stages.exposed, chainView);
  }
  graph.addPass(
    "present",
    {
      reads: [
        ...sceneReads,
        ...(stages.exposed.length > 0 ? exposed!.handles : []),
        displayResolved,
        adaptation,
      ],
      writes: [output, ldr],
    },
    present.present,
  );
  if (stages.display.length > 0) {
    registerSlot(engine, graph, chain, shown!, stages.display, chainView);
    graph.addPass(
      "present.final",
      { reads: shown!.handles, writes: [output] },
      present.final,
    );
  }

  return frame;
}
