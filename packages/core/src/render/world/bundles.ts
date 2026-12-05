// A world's GPU work for a tick: the cull, its render bundles and its translucent
// draws.
import { destroyGpu } from "../../gpu/deferredDestroys.ts";
import type { LaterState } from "../../gpu/laterPipelines.ts";
import type { WorldDraws } from "../../scene/world/worldDraws.ts";
import {
  MATERIAL_SIZE,
  RECORD_WORDS,
  INSTANCE_COUNT_WORD,
  INSTANCE_FIRST_WORD,
  MATERIAL_WORDS,
  MaterialFlags,
  PROPERTY_TEXTURE_BINDING,
  ALL_VIEWS,
  TRANSFORM_WORD,
  FLAGS_WORD,
  RecordFlags,
  VIEW_MASK_WORD,
  TRANSFORM_WORDS,
  INSTANCE_WORDS,
  PICK_DEPTH_FORMAT,
  PICK_FORMATS,
  CAP_PARITY_FORMAT,
} from "../layout.ts";
import { bindSlab } from "./tables.ts";
import type { CapParityKind, SurfaceKey } from "../../scene/RenderContext.ts";
import { clippedKey } from "../../scene/world/clips.ts";
import type { World } from "../../scene/World.ts";
import { uploadTables } from "../../scene/world/featureTables.ts";
import {
  createSplats,
  pointGroup,
  writePointParams,
} from "../../scene/world/points.ts";
import { resolveTransforms } from "../../scene/world/transforms.ts";
import type { Batch, PatchMesh } from "../../scene/world/types.ts";
import {
  drawnTranslucent,
  engineKeys,
  ghostsInAnyView,
  masked,
  recordedIn,
  strokeBatch,
  surfaceKeyOf,
  translucent,
} from "./surfaceKeys.ts";
import type { WorldRaster } from "./worldRaster.ts";
import type { WorldScene } from "../../scene/world/worldScene.ts";

/** Rasterizer side: recording bundles and encoding translucent draws. */
export interface BundleWorld extends Pick<
  World,
  | "clipBuffer"
  | "clipSets"
  | "ctx"
  | "itemBuffer"
  | "materialBuffer"
  | "recordBuffer"
  | "shaderReady"
  | "slabs"
> {
  readonly raster: Pick<
    WorldRaster,
    | "_submission"
    | "brokenTextureSets"
    | "bundle"
    | "casters"
    | "castersFor"
    | "clippedBundles"
    | "depthBundle_"
    | "depthFor"
    | "drawArguments"
    | "drawRows"
    | "heights"
    | "heightsFor"
    | "imagerySampler"
    | "imageryView"
    | "instances"
    | "pickBundle_"
    | "pickFor"
    | "pipelineGaps"
    | "pipelineStates"
    | "pipelineStatesGhosts"
    | "placementTable"
    | "prepassBundle_"
    | "prepassFor"
    | "retestBundles"
    | "shaderGroups"
    | "textureSetEntries"
    | "textureSets"
    | "transforms"
    | "translucentDraws"
  >;
  readonly draws: Pick<
    WorldDraws,
    | "batchList"
    | "drawBatches"
    | "drawCount"
    | "instances"
    | "materialsU32"
    | "recordsF32"
    | "recordsU32"
    | "transforms"
  >;
  readonly scene: Pick<WorldScene, "transformHiddenWorld" | "transformWorld">;
}

/** Rasterizer side: writing the batch table and encoding the cull. */
export interface CullWorld extends Pick<World, "ctx" | "hasDraw" | "slabs"> {
  readonly raster: Pick<
    WorldRaster,
    | "records"
    | "batchBuffer"
    | "cullBindGroup"
    | "cullPassDesc"
    | "dicePassDesc"
    | "drawArguments"
    | "drawRows"
    | "frameComputes"
    | "instances"
    | "patchDraws"
    | "patchWorldBindGroup"
    | "pendingUploads"
    | "pointCounts"
    | "pointCullBindGroup"
    | "pointDraws"
    | "splats"
    | "transforms"
    | "uploadChunks"
  >;
  readonly draws: Pick<
    WorldDraws,
    | "batchList"
    | "drawBatches"
    | "drawConstants"
    | "drawCount"
    | "instanceHighWater"
    | "instances"
    | "materialsU32"
    | "recordsU32"
    | "transforms"
    | "uploadsPending"
  >;
  readonly scene: Pick<
    WorldScene,
    "meshRanges" | "nextTableId" | "tableColumns" | "tableIds"
  >;
}

/** Rasterizer side, resolving the scene's transforms first: one tick's preparation of the tables. */
export interface PrepareWorld extends Pick<
  World,
  | "addAnchor"
  | "changedViews"
  | "clipBuffer"
  | "clipSets"
  | "ctx"
  | "flushUploads"
  | "hasDraw"
  | "itemBuffer"
  | "materialBuffer"
  | "recordBuffer"
  | "shaderReady"
  | "slabs"
  | "transformAlive"
  | "version"
> {
  readonly raster: Pick<
    WorldRaster,
    | "records"
    | "_submission"
    | "batchBuffer"
    | "bindingsGeneration"
    | "brokenTextureSets"
    | "bundle"
    | "casters"
    | "castersFor"
    | "clippedBundles"
    | "cullBindGroup"
    | "cullParams"
    | "cullParamsData"
    | "cullPassDesc"
    | "depthBundle_"
    | "depthFor"
    | "dicePassDesc"
    | "drawArguments"
    | "drawRows"
    | "frameComputes"
    | "heights"
    | "heightsFor"
    | "imagerySampler"
    | "imageryView"
    | "instances"
    | "patchDraws"
    | "patchWorldBindGroup"
    | "pendingUploads"
    | "pipelineGaps"
    | "pipelineStates"
    | "pipelineStatesGhosts"
    | "placementTable"
    | "pointCounts"
    | "pointCullBindGroup"
    | "pointDraws"
    | "prepassBundle_"
    | "prepassFor"
    | "retestBundles"
    | "shaderGroups"
    | "splats"
    | "textureSetEntries"
    | "textureSets"
    | "transforms"
    | "translucentDraws"
    | "uploadChunks"
  >;
  readonly draws: Pick<
    WorldDraws,
    | "batchList"
    | "batchesShownChanged"
    | "billboardReach"
    | "drawBatches"
    | "drawConstants"
    | "drawCount"
    | "instanceHighWater"
    | "instances"
    | "materialsDirty"
    | "materialsF32"
    | "materialsU32"
    | "recordsF32"
    | "recordsU32"
    | "transformBillboardBase"
    | "transforms"
    | "uploadsPending"
  >;
  readonly scene: Pick<
    WorldScene,
    | "anchorPlaceRevision_"
    | "anchorPlaces"
    | "anchorSlots"
    | "bodyAnchors"
    | "materialCount"
    | "meshRanges"
    | "nextTableId"
    | "tableColumns"
    | "tableIds"
    | "transformAnchor"
    | "transformChildren"
    | "transformFrames"
    | "transformGeneration"
    | "transformHidden"
    | "transformHiddenWorld"
    | "transformLive"
    | "transformLocal"
    | "transformParent"
    | "transformPending"
    | "transformPendingFlag"
    | "transformResolve"
    | "transformRevision_"
    | "transformStamp"
    | "transformWorld"
  >;
}

export function prepareFrame(world: PrepareWorld): GPURenderBundle {
  const queue = world.ctx.device.queue;
  world.flushUploads();
  resolveTransforms(world);
  world.draws.uploadsPending = true;
  if (world.draws.materialsDirty) {
    queue.writeBuffer(
      world.materialBuffer,
      0,
      world.draws.materialsF32.buffer,
      0,
      world.scene.materialCount * MATERIAL_SIZE,
    );
    world.draws.materialsDirty = false;
  }
  // A custom shader's texture loaded or changed: its groups are new.
  const generation = world.ctx.shaderBindings.generation;
  if (generation !== world.raster.bindingsGeneration) {
    world.raster.bindingsGeneration = generation;
    world.raster.bundle = undefined;
    world.raster.translucentDraws = undefined;
  }
  // A clip that ghosts, added or removed while the later round compiles,
  // changes what each batch waits for: record again, so the gaps follow.
  if (
    world.raster.bundle &&
    !world.ctx.pipelines.laterAllMade() &&
    ghostsInAnyView(world.clipSets) !== world.raster.pipelineStatesGhosts
  ) {
    world.raster.bundle = undefined;
  }
  if (!world.raster.bundle) {
    world.raster.pipelineGaps.clear();
    // Asked again: a pipeline made or failed since records the bundle again.
    world.raster.pipelineStates.clear();
    writeBatches(world);
    world.raster.bundle = recordBundle(world);
    markPipelineWaits(world);
  } else if (world.draws.batchesShownChanged) {
    world.raster.pipelineGaps.clear();
    world.raster.bundle = recordBundle(world);
    markPipelineWaits(world);
  }
  world.draws.batchesShownChanged = false;
  world.raster.cullParamsData[0] = world.draws.drawCount;
  world.raster.cullParamsData[1] = world.draws.batchList.length;
  world.raster.cullParamsData[2] = world.draws.instanceHighWater;
  // Instance items follow the draw rows (cull.slang `firstInstanceItem`).
  world.raster.cullParamsData[3] = world.raster.drawRows;
  queue.writeBuffer(world.raster.cullParams, 0, world.raster.cullParamsData);
  return world.raster.bundle;
}

export function shadowBundle(world: BundleWorld): GPURenderBundle {
  if (
    !world.raster.casters ||
    world.raster.castersFor !== world.raster.bundle
  ) {
    world.raster.casters = recordBundle(world, "shadow");
    world.raster.castersFor = world.raster.bundle;
  }
  return world.raster.casters;
}

export function heightBundle(world: BundleWorld): GPURenderBundle {
  if (
    !world.raster.heights ||
    world.raster.heightsFor !== world.raster.bundle
  ) {
    world.raster.heights = recordBundle(world, "height");
    world.raster.heightsFor = world.raster.bundle;
  }
  return world.raster.heights;
}

export function prepassBundle(world: BundleWorld): GPURenderBundle {
  if (
    !world.raster.prepassBundle_ ||
    world.raster.prepassFor !== world.raster.bundle
  ) {
    world.raster.prepassBundle_ = recordBundle(world, "prepass");
    world.raster.prepassFor = world.raster.bundle;
  }
  return world.raster.prepassBundle_;
}

export function depthBundle(world: BundleWorld): GPURenderBundle {
  if (
    !world.raster.depthBundle_ ||
    world.raster.depthFor !== world.raster.bundle
  ) {
    world.raster.depthBundle_ = recordBundle(world, "depth");
    world.raster.depthFor = world.raster.bundle;
  }
  return world.raster.depthBundle_;
}

/**
 * The bundle drawing what a pick variant draws (`recordBundle` `pick`): meshes
 * non-indexed and patch draws, into the pick's targets, current with
 * `prepareFrame`'s. Undefined before the first.
 */
export function pickBundle(world: BundleWorld): GPURenderBundle | undefined {
  if (!world.raster.bundle) {
    return undefined;
  }
  if (
    !world.raster.pickBundle_ ||
    world.raster.pickFor !== world.raster.bundle
  ) {
    world.raster.pickBundle_ = recordBundle(world, "pick");
    world.raster.pickFor = world.raster.bundle;
  }
  return world.raster.pickBundle_;
}

/**
 * The bundle of `kind` for a view whose clips are on: the same draws with
 * the clipped pipelines (`RenderContext.clippedPipeline`), recorded when
 * first asked for and again whenever the unclipped bundle is (it carries
 * the draws' and pipelines' changes). Undefined before the world's first
 * frame. A view without clips uses the plain bundles above, and their
 * pipelines have no clip test.
 */
export function clippedBundle(
  world: BundleWorld,
  kind: BundleKind,
): GPURenderBundle | undefined {
  const base = world.raster.bundle;
  if (!base) {
    return undefined;
  }
  let entry = world.raster.clippedBundles.get(kind);
  if (!entry || entry.for !== base) {
    entry = { bundle: recordBundle(world, kind, true), for: base };
    world.raster.clippedBundles.set(kind, entry);
  }
  return entry.bundle;
}

/**
 * The second phase's bundle of `kind` ("opaque", "depth" or "prepass") for a
 * view with two-phase occlusion culling (render/view/occlusionCull.ts): the
 * occludable batches' draws from their second set of arguments and slices.
 * Recorded when first asked for and again whenever the draw bundle is;
 * undefined before the world's first frame. Views with clips don't cull by
 * occlusion: there is no clipped one.
 */
export function retestBundle(
  world: BundleWorld,
  kind: "opaque" | "depth" | "prepass",
): GPURenderBundle | undefined {
  const base = world.raster.bundle;
  if (!base) {
    return undefined;
  }
  let entry = world.raster.retestBundles.get(kind);
  if (!entry || entry.for !== base) {
    entry = { bundle: recordBundle(world, kind, false, true), for: base };
    world.raster.retestBundles.set(kind, entry);
  }
  return entry.bundle;
}

export type BundleKind =
  "opaque" | "shadow" | "height" | "prepass" | "depth" | "pick" | "caps";

/**
 * A view's cull. `occlusion`: the view's own cull with two-phase occlusion
 * culling (render/view/occlusionCull.ts), its group 2: the first phase, and
 * both phases' arguments; the second phase is `encodeRetest`, after the
 * first phase's depth and pyramid.
 */
export function encodeCull(
  world: CullWorld,
  encoder: GPUCommandEncoder,
  timestampWrites?: GPUComputePassTimestampWrites,
  points = true,
  pixels = 0,
  diceWrites?: () => GPUComputePassTimestampWrites | undefined,
  occlusion?: GPUBindGroup,
  viewGroup?: GPUBindGroup,
): void {
  const { pipelines } = world.ctx;
  const currentViewBindGroup = viewGroup ?? world.ctx.currentViewBindGroup;
  // The batches' instance counts start at zero (cull.slang `append`
  // counts into them); the rest of the arguments `writeDrawArgs` writes.
  world.raster.drawArguments.clear(
    encoder,
    world.draws.batchList.length,
    occlusion !== undefined,
  );
  if (points && world.raster.pointDraws.size) {
    encoder.clearBuffer(world.raster.pointCounts);
    if ([...world.raster.pointDraws.values()].some((d) => d.tiny > 0)) {
      if (pixels > world.raster.splats.pixels) {
        // Larger buffers: every point draw's group binds them.
        destroyGpu(world.raster.splats.depth);
        destroyGpu(world.raster.splats.color);
        destroyGpu(world.raster.splats.feature);
        world.raster.splats = createSplats(world, pixels);
        for (const draw of world.raster.pointDraws.values()) {
          draw.group = pointGroup(world, draw);
        }
      }
      encoder.clearBuffer(
        world.raster.splats.depth,
        0,
        Math.max(4, pixels * 4),
      );
    }
  }
  world.raster.cullPassDesc.timestampWrites = timestampWrites;
  const pass = encoder.beginComputePass(world.raster.cullPassDesc);
  // Once per frame, before any view's culling reads the tables.
  uploadTables(world, pass);
  pass.setBindGroup(0, currentViewBindGroup);
  pass.setBindGroup(1, world.raster.cullBindGroup);
  if (occlusion) {
    pass.setBindGroup(2, occlusion);
  }
  pass.setPipeline(
    occlusion ? pipelines.cullRecordsOccluded : pipelines.cullRecords,
  );
  pass.dispatchWorkgroups(Math.ceil(Math.max(world.draws.drawCount, 1) / 64));
  if (world.draws.instanceHighWater > 0) {
    pass.setPipeline(
      occlusion ? pipelines.cullInstancesOccluded : pipelines.cullInstances,
    );
    // Two dimensions past 65,535 groups (`cullInstances` reads them).
    const groups = Math.ceil(world.draws.instanceHighWater / 64);
    const x = Math.min(groups, 65535);
    pass.dispatchWorkgroups(x, Math.ceil(groups / x));
  }
  pass.setPipeline(
    occlusion ? pipelines.writeDrawArgsOccluded : pipelines.writeDrawArgs,
  );
  pass.dispatchWorkgroups(
    Math.ceil(Math.max(world.draws.batchList.length, 1) / 64),
  );
  // Point draws: their points in view into their lists (or splatted),
  // then their arguments (over `writeDrawArgs`'), with the narrower
  // world group their kernels read. Until the point kernels are made
  // (CS-1720) a point set without a culler of its own isn't culled: it
  // waits for them, drawn in no pass (`engineKeys`); a culler that falls
  // back on them checks the same (PointCuller.ts).
  const pointKernels = pipelines.kernelsMade("points");
  if (points && world.raster.pointDraws.size) {
    pass.setBindGroup(1, world.raster.pointCullBindGroup);
  }
  for (const draw of points ? world.raster.pointDraws.values() : []) {
    if (!pointKernels && !draw.culler) {
      continue;
    }
    pass.setBindGroup(2, draw.group);
    const groups = Math.ceil(Math.max(1, draw.mesh.points.capacity) / 64);
    const x = Math.min(groups, 65535);
    const y = Math.ceil(groups / x);
    if (draw.culler) {
      draw.culler.encode(pass, x, y);
      continue;
    }
    pass.setPipeline(pipelines.cullPoints);
    pass.dispatchWorkgroups(x, y);
    pass.setPipeline(pipelines.writePointArgs);
    pass.dispatchWorkgroups(1);
  }
  // Patch draws the cull kept: their spans into chunks of cells, then
  // their draws' arguments (over the item counts the cull wrote there), in
  // a pass of their own so the timer shows the dice apart from the cull.
  // A draw no view shows has zeroed arguments already.
  pass.end();
  // Until the dice's kernels are made (CS-1720) nothing is diced: a patch
  // draw waits for them, drawn in no pass and undiced (`World.ready`).
  if (world.raster.patchDraws.size && pipelines.kernelsMade("patches")) {
    for (const draw of world.raster.patchDraws.values()) {
      encoder.clearBuffer(draw.stats);
      draw.diced = false;
    }
    world.raster.dicePassDesc.timestampWrites = diceWrites?.();
    const dice = encoder.beginComputePass(world.raster.dicePassDesc);
    dice.setBindGroup(0, currentViewBindGroup);
    dice.setBindGroup(1, world.raster.patchWorldBindGroup);
    for (const draw of world.raster.patchDraws.values()) {
      if (draw.batch.shown === 0) {
        continue;
      }
      draw.diced = true;
      dice.setBindGroup(2, draw.group);
      dice.setPipeline(pipelines.dicePatches);
      dice.dispatchWorkgroups(Math.ceil(draw.mesh.patches.spans / 64));
      dice.setPipeline(pipelines.writePatchArgs);
      dice.dispatchWorkgroups(1);
    }
    dice.end();
  }
}

/**
 * The second phase of two-phase occlusion culling (cull.slang
 * `retestOccluded`): the items the first phase listed, against the pyramid
 * built from its depth since, into their batches' second set of arguments.
 * The same groups as the view's `encodeCull` with `occlusion`.
 */
export function encodeRetest(
  world: CullWorld,
  encoder: GPUCommandEncoder,
  occlusion: GPUBindGroup,
  timestampWrites?: GPUComputePassTimestampWrites,
): void {
  const { pipelines, currentViewBindGroup } = world.ctx;
  const pass = encoder.beginComputePass({
    label: "occlusion-retest",
    ...(timestampWrites ? { timestampWrites } : {}),
  });
  pass.setBindGroup(0, currentViewBindGroup);
  pass.setBindGroup(1, world.raster.cullBindGroup);
  pass.setBindGroup(2, occlusion);
  pass.setPipeline(pipelines.retestOccluded);
  // A thread an item at most: the list is never longer than the items.
  const groups = Math.ceil(
    Math.max(world.draws.drawCount + world.draws.instanceHighWater, 1) / 64,
  );
  const x = Math.min(groups, 65535);
  pass.dispatchWorkgroups(x, Math.ceil(groups / x));
  pass.end();
}

/**
 * Whether two-phase occlusion culling may cull a batch's items (its batch
 * table flag, cull.slang `occludable`): opaque triangles the opaque pass's
 * depth prepass draws, in the engine's pipelines. Never a material that
 * blends (its translucent part draws in the translucent passes from the same
 * arguments), a line, a point set, a patch draw (the dice reads its
 * arguments), a billboard (its corners are offsets on screen, outside its
 * sphere) or a custom shader's draw (its vertex stage may move what it draws).
 */
export function occludable(
  batch: Pick<
    Batch,
    "material" | "points" | "patches" | "billboard" | "shader" | "mesh"
  >,
  materialsU32: Uint32Array,
): boolean {
  return (
    !batch.points &&
    !batch.patches &&
    !batch.billboard &&
    batch.shader === undefined &&
    batch.mesh.topology !== "line-list" &&
    (materialsU32[batch.material * MATERIAL_WORDS + 12]! &
      (MaterialFlags.alphaBlend | MaterialFlags.blendedOnly)) ===
      0
  );
}

/** Assigns each batch its slice of the item list and uploads the batch table. */
function writeBatches(world: CullWorld): void {
  const table = new Uint32Array(Math.max(1, world.draws.batchList.length) * 4);
  let items = 0;
  for (const batch of world.draws.batchList) {
    items += batch.items;
  }
  const direct = new Uint32Array(Math.max(1, items));
  const fill = new Uint32Array(world.draws.batchList.length);
  let base = 0;
  for (const batch of world.draws.batchList) {
    batch.itemBase = base;
    const o = batch.index * 4;
    table[o] = base;
    table[o + 1] = batch.mesh.indexCount;
    table[o + 2] = batch.mesh.firstIndex;
    table[o + 3] = occludable(batch, world.draws.materialsU32) ? 1 : 0;
    base += batch.items;
  }
  for (let i = 0; i < world.draws.drawCount; i++) {
    const batch = world.draws.drawBatches[i];
    if (!batch) {
      continue;
    }
    const o = i * RECORD_WORDS;
    const count = world.draws.recordsU32[o + INSTANCE_COUNT_WORD]!;
    if (count === 0) {
      direct[batch.itemBase + fill[batch.index]!++] = i;
    } else {
      const first =
        world.raster.drawRows +
        world.draws.recordsU32[o + INSTANCE_FIRST_WORD]!;
      for (let k = 0; k < count; k++) {
        direct[batch.itemBase + fill[batch.index]!++] = first + k;
      }
    }
  }
  const queue = world.ctx.device.queue;
  queue.writeBuffer(world.raster.batchBuffer, 0, table);
  world.raster.drawArguments.writeDirect(direct);
  for (const [record, draw] of world.raster.pointDraws) {
    writePointParams(world, draw, record);
  }
}

/**
 * One draw per batch, grouped by cull mode and texture set: the opaque
 * pass's, or the sun's shadow casters' (depth only; no lines).
 */
export function recordBundle(
  world: BundleWorld,
  kind: BundleKind = "opaque",
  clipped = false,
  retest = false,
): GPURenderBundle {
  const { device, targets, currentViewBindGroup } = world.ctx;
  // Height captures draw the casters, with their own pipelines.
  const height = kind === "height";
  const shadow = kind === "shadow" || height;
  const prepass = kind === "prepass";
  const depth = kind === "depth";
  // The pick variant: single-sampled, into the pick's few-pixel targets.
  const pick = kind === "pick";
  // The section caps' parity pass: the solids' fragments, single-sampled, into
  // its two parity targets, whatever the clips are (`RenderContext.capParity`).
  const caps = kind === "caps";
  const encoder = device.createRenderBundleEncoder(
    caps
      ? {
          label: "world.capsBundle",
          colorFormats: [CAP_PARITY_FORMAT, CAP_PARITY_FORMAT],
          sampleCount: 1,
        }
      : pick
        ? {
            label: "world.pickBundle",
            colorFormats: [...PICK_FORMATS],
            depthStencilFormat: PICK_DEPTH_FORMAT,
            sampleCount: 1,
          }
        : shadow || prepass
          ? {
              label: `world.${kind}Bundle`,
              colorFormats: prepass ? ["rgba16float"] : [],
              depthStencilFormat: "depth32float",
              sampleCount: 1,
            }
          : {
              label: `${depth ? "world.depthBundle" : "world.bundle"}${retest ? ".retest" : ""}`,
              colorFormats: targets.colorFormats,
              depthStencilFormat: targets.depthFormat,
              sampleCount: targets.sampleCount,
            },
  );
  // The pick variant draws over the window's own view block.
  encoder.setBindGroup(
    0,
    shadow
      ? world.ctx.shadowViewBindGroup
      : pick
        ? world.ctx.pickViewBindGroup
        : currentViewBindGroup,
  );
  // Group 1 and the index buffer are the batch's slab's (set below).
  // Casters: depth, the fragment stage clipping placeholders, and where
  // a material cuts out (alpha mask) its cutoff too.
  // Blended surfaces draw their opaque parts here, cut out where they're
  // translucent (opaque.wgsl `cutOut`); the rest in the translucent
  // passes (`encodeTranslucent`). Glass lets the sun through.
  // The pipeline of each batch, and which batches a bundle records,
  // are `surfaceKeys.ts`: a shader swap asks the same.
  const keyOf = (batch: Batch): SurfaceKey =>
    surfaceKeyOf(
      kind as Exclude<BundleKind, "caps">,
      batch,
      masked(world, batch),
    );
  const rank = (batch: Batch) =>
    batch.mesh.topology === "line-list" ? 2 : Number(batch.doubleSided);
  // A batch waiting for an engine pipeline, or needing one that failed, is
  // in no pass (CS-1711, `pipelineStates`; its gap is `markPipelineWaits`').
  const state = pipelineStates(world);
  const gaps = new Set<Batch>();
  const order = world.draws.batchList
    .filter(
      (batch) => recordedIn(world, kind, batch) && state(batch) === "made",
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.shader?.id ?? 0) - (b.shader?.id ?? 0) ||
        (a.route?.id ?? 0) - (b.route?.id ?? 0) ||
        a.textureSet - b.textureSet ||
        a.mesh.slab - b.mesh.slab,
    );
  const direct = world.raster._submission === "direct";
  let pipeline: GPURenderPipeline | undefined;
  let group: GPUBindGroup | undefined;
  let slab = -1;
  for (const batch of order) {
    if (retest && !occludable(batch, world.draws.materialsU32)) {
      continue;
    }
    if (batch.mesh.slab !== slab) {
      slab = batch.mesh.slab;
      bindSlab(world, encoder, slab);
    }
    const key = caps ? undefined : keyOf(batch);
    const {
      pipeline: wanted,
      custom,
      pending,
    } = caps
      ? capParityPipeline(world, batch)
      : batchPipeline(world, batch, key!, clipped);
    if (pending) {
      gaps.add(batch);
    }
    if (!wanted) {
      continue;
    }
    if (wanted !== pipeline) {
      pipeline = wanted;
      encoder.setPipeline(pipeline);
    }
    const wantedGroup = setGroup(world, batch, custom);
    if (wantedGroup !== group) {
      group = wantedGroup;
      encoder.setBindGroup(2, group);
    }
    // A patch draw's index buffer replaced the slab's: the next draw binds it again.
    if (
      world.raster.drawArguments.drawBatch(encoder, batch, direct, pick, retest)
    ) {
      slab = -1;
    }
  }
  const gapKey = `${kind}${clipped ? "+clip" : ""}${retest ? "+retest" : ""}`;
  if (gaps.size > 0) {
    world.raster.pipelineGaps.set(gapKey, gaps);
  } else {
    world.raster.pipelineGaps.delete(gapKey);
  }
  return encoder.finish();
}

/** Per world: records it again, and wakes the engine, once a pipeline it waits for settles. */
const pipelineSettled = new WeakMap<BundleWorld, () => void>();

/**
 * Where a batch's engine pipelines are (CS-1711, `Pipelines.surfaceState`),
 * the one place a draw waits for one by name: every pipeline it is drawn or
 * asked for with, in any pass of any view (`engineKeys`), so it is drawn in
 * all of its passes or in none, never with a stand-in. "made": drawn.
 * "waiting": in no pass yet, a gap (`markPipelineWaits`); the world records
 * again when one it waits for settles. "failed": in no pass, and no gap: it
 * never draws, as a broken texture set doesn't, and the engine's errors have
 * the failure. Asked once per draw bundle recorded (`pipelineStates` in the
 * world's raster), and not at all once every later pipeline is made. A
 * custom shader's batch waits too: the engine's are its stand-ins.
 */
function pipelineStates(world: BundleWorld): (batch: Batch) => LaterState {
  const pipelines = world.ctx.pipelines;
  if (pipelines.laterAllMade()) {
    return () => "made";
  }
  const states = world.raster.pipelineStates;
  // What a batch needs depends on whether a clip ghosts what it removes
  // (`engineKeys`): a clip added or removed since the map was filled gives
  // other keys, so every answer is asked again.
  const ghosts = ghostsInAnyView(world.clipSets);
  if (ghosts !== world.raster.pipelineStatesGhosts) {
    world.raster.pipelineStatesGhosts = ghosts;
    states.clear();
  }
  let settled = pipelineSettled.get(world);
  if (!settled) {
    settled = () => {
      world.shaderReady();
      world.ctx.wake();
    };
    pipelineSettled.set(world, settled);
  }
  const ready = settled;
  return (batch) => {
    let state = states.get(batch);
    if (state === undefined) {
      state = pipelines.surfaceState(engineKeys(world, batch, ghosts), ready);
      states.set(batch, state);
    }
    return state;
  };
}

/**
 * The batches that wait for an engine pipeline (`pipelineStates`) and that
 * a view shows, or whose shadows it does: a gap of their own (`World.ready`),
 * whichever passes would draw them, the translucent ones' included.
 */
function markPipelineWaits(world: BundleWorld): void {
  const gaps = new Set<Batch>();
  if (!world.ctx.pipelines.laterAllMade()) {
    const state = pipelineStates(world);
    for (const batch of world.draws.batchList) {
      if (
        (batch.shown > 0 || batch.casters > 0) &&
        !strokeBatch(batch) &&
        state(batch) === "waiting"
      ) {
        gaps.add(batch);
      }
    }
  }
  if (gaps.size > 0) {
    world.raster.pipelineGaps.set(LATER_GAPS, gaps);
  } else {
    world.raster.pipelineGaps.delete(LATER_GAPS);
  }
}

/** `pipelineGaps`' key for the batches that wait for an engine pipeline. */
const LATER_GAPS = "later pipelines";

/**
 * A batch's pipeline in the section caps' parity pass: the engine's own, by
 * its kind of draw (a custom shader's stages aren't used: only the surfaces'
 * positions count). Undefined, pending, while it is made.
 */
function capParityPipeline(
  world: BundleWorld,
  batch: Batch,
): {
  pipeline: GPURenderPipeline | undefined;
  custom: false;
  pending: boolean;
} {
  const kind: CapParityKind = batch.patches
    ? (batch.mesh as PatchMesh).patches.trimmed
      ? "patchTrimmed"
      : "patch"
    : "mesh";
  const route = batch.route;
  const pipeline = route
    ? world.ctx.pipelines.capParityRouted(kind, route, () => {
        world.shaderReady();
        world.ctx.wake();
      })
    : world.ctx.pipelines.capParity(kind, () => {
        world.shaderReady();
        world.ctx.wake();
      });
  return {
    pipeline,
    custom: false,
    pending:
      !pipeline &&
      (route
        ? world.ctx.pipelines.capParityRoutedPending(kind, route)
        : world.ctx.pipelines.capParityPending(kind)),
  };
}

/**
 * A batch's pipeline for a pass: its custom shader's once made, else the
 * engine's (then recorded again when it is ready). `clipped`: for a view with
 * clips, the shader's clipped one, else its plain one, else the engine's
 * clipped one, else the engine's plain one (while the others are made).
 * `custom` is whether it is the shader's.
 */
function batchPipeline(
  world: BundleWorld,
  batch: Batch,
  key: SurfaceKey,
  clipped = false,
): { pipeline: GPURenderPipeline; custom: boolean; pending: boolean } {
  // A shader turned off (`CustomShader.enabled`, a lost device's suspension)
  // draws as a failed one does: with the engine's pipeline.
  const shader = batch.shader?.enabled === false ? undefined : batch.shader;
  const route = batch.route;
  let pending = false;
  if (shader || route) {
    const { shaders, shaderBindings } = world.ctx;
    // Textures still loading read white: the batch isn't final either.
    pending = shader !== undefined && shaderBindings.pending(shader);
    if (clipped) {
      const own = shaders.pipeline(
        shader,
        clippedKey(key),
        world.shaderReady,
        route,
      );
      if (own) {
        return { pipeline: own, custom: shader !== undefined, pending };
      }
      pending ||= shaders.pending(shader, clippedKey(key), route);
    }
    const own = shaders.pipeline(shader, key, world.shaderReady, route);
    if (own) {
      return { pipeline: own, custom: shader !== undefined, pending };
    }
    pending ||= shaders.pending(shader, key, route);
  }
  const standIn =
    clipped && world.ctx.pipelines.clippedPipeline(key, world.shaderReady);
  if (clipped && !standIn) {
    pending ||= world.ctx.pipelines.clippedPending(key);
  }
  return {
    pipeline: standIn || world.ctx.pipelines[key],
    custom: false,
    pending,
  };
}

/**
 * A batch's group 2: its texture set's, or with its custom shader's
 * pipeline (not the engine's stand-in) and uniforms, beside the shader's.
 */
function setGroup(
  world: BundleWorld,
  batch: Batch,
  custom: boolean,
): GPUBindGroup {
  const shader = batch.shader;
  const plain = world.raster.textureSets[batch.textureSet]!;
  if (!shader || !custom) {
    return plain;
  }
  const layout = world.ctx.pipelines.setLayout(shader);
  if (!layout) {
    return plain;
  }
  const own = world.ctx.shaderBindings.entries(shader);
  const groupKey = `${batch.textureSet}|${shader.id}|${own.version}`;
  let group = world.raster.shaderGroups.get(groupKey);
  if (!group) {
    group = world.ctx.device.createBindGroup({
      label: `world.textureSet ${shader.label}`,
      layout,
      entries: [
        ...world.raster.textureSetEntries[batch.textureSet]!.filter(
          (e) =>
            shader.readsPropertyTextures ||
            e.binding < PROPERTY_TEXTURE_BINDING,
        ),
        ...own.entries,
      ],
    });
    // Older versions of this shader's group are unused now.
    for (const k of world.raster.shaderGroups.keys()) {
      if (k.startsWith(`${batch.textureSet}|${shader.id}|`)) {
        world.raster.shaderGroups.delete(k);
      }
    }
    world.raster.shaderGroups.set(groupKey, group);
  }
  return group;
}

export function translucentRange(
  owner: BundleWorld,
  eye: ArrayLike<number>,
  viewBit: number = ALL_VIEWS,
): { near: number; far: number } | undefined {
  if (!owner.raster.translucentDraws) {
    owner.raster.translucentDraws = [];
    for (let i = 0; i < owner.draws.drawCount; i++) {
      const batch = owner.draws.drawBatches[i];
      if (batch && translucent(owner, batch)) {
        owner.raster.translucentDraws.push(i);
      }
    }
  }
  if (owner.raster.translucentDraws.length === 0) {
    return undefined;
  }
  const u = owner.draws.recordsU32;
  const f = owner.draws.recordsF32;
  const world = owner.scene.transformWorld;
  let near = Infinity;
  let far = 0;
  const sphere = (x: number, y: number, z: number, radius: number) => {
    const d = Math.hypot(x - eye[0]!, y - eye[1]!, z - eye[2]!);
    near = Math.min(near, d - radius);
    far = Math.max(far, d + radius);
  };
  for (const i of owner.raster.translucentDraws) {
    const o = i * RECORD_WORDS;
    const t = u[o + TRANSFORM_WORD]!;
    if (
      u[o + FLAGS_WORD]! & RecordFlags.hidden ||
      (u[o + VIEW_MASK_WORD]! & viewBit) === 0 ||
      owner.scene.transformHiddenWorld[t] === 1
    ) {
      continue;
    }
    const w = t * 16;
    const scale = owner.draws.transforms.f32[t * TRANSFORM_WORDS + 3]!;
    const local = [f[o]!, f[o + 1]!, f[o + 2]!];
    const point = (p: readonly number[], k: number) =>
      world[w + k]! * p[0]! +
      world[w + 4 + k]! * p[1]! +
      world[w + 8 + k]! * p[2]! +
      world[w + 12 + k]!;
    const count = u[o + INSTANCE_COUNT_WORD]!;
    if (count === 0) {
      sphere(
        point(local, 0),
        point(local, 1),
        point(local, 2),
        f[o + 3]! * scale,
      );
      continue;
    }
    const first = u[o + INSTANCE_FIRST_WORD]!;
    const it = owner.draws.instances.f32;
    for (let j = first; j < first + count; j++) {
      const a = j * INSTANCE_WORDS;
      if (owner.draws.instances.u32[a + 14]! & 1) {
        continue;
      }
      const p = [0, 1, 2].map(
        (row) =>
          it[a + row * 4]! * local[0]! +
          it[a + row * 4 + 1]! * local[1]! +
          it[a + row * 4 + 2]! * local[2]! +
          it[a + row * 4 + 3]!,
      );
      const instanceScale = Math.max(
        Math.hypot(it[a]!, it[a + 4]!, it[a + 8]!),
        Math.hypot(it[a + 1]!, it[a + 5]!, it[a + 9]!),
        Math.hypot(it[a + 2]!, it[a + 6]!, it[a + 10]!),
      );
      sphere(
        point(p, 0),
        point(p, 1),
        point(p, 2),
        f[o + 3]! * scale * instanceScale,
      );
    }
  }
  return far > 0 ? { near: Math.max(near, 0), far } : undefined;
}

export function encodeTranslucent(
  world: BundleWorld,
  pass: GPURenderPassEncoder,
  keyOf: (doubleSided: boolean, patches: boolean) => SurfaceKey,
  group: GPUBindGroup,
  clipped = false,
  ghosts = false,
): void {
  pass.setBindGroup(0, world.ctx.currentViewBindGroup);
  pass.setBindGroup(3, group);
  const direct = world.raster._submission === "direct";
  let current: GPURenderPipeline | undefined;
  let bound: GPUBindGroup | undefined;
  let slab = -1;
  const state = pipelineStates(world);
  for (const batch of world.draws.batchList) {
    // `ghosts`: the view's clips ghost what they remove, which the
    // translucent passes draw from every opaque triangle batch too (the
    // fragment stage keeps only what is ghosted, surface.slang). A patch
    // draw's chunks are its view's dice (the same the opaque pass draws).
    // A batch waiting for a pipeline, or needing one that failed, is in no
    // pass (`pipelineStates`).
    if (!drawnTranslucent(world, batch, ghosts) || state(batch) !== "made") {
      continue;
    }
    if (batch.mesh.slab !== slab) {
      slab = batch.mesh.slab;
      bindSlab(world, pass, slab);
    }
    const key = keyOf(batch.doubleSided, batch.patches);
    const { pipeline: wanted, custom } = batchPipeline(
      world,
      batch,
      key,
      clipped,
    );
    if (wanted !== current) {
      current = wanted;
      pass.setPipeline(wanted);
    }
    const wantedGroup = setGroup(world, batch, custom);
    if (wantedGroup !== bound) {
      bound = wantedGroup;
      pass.setBindGroup(2, bound);
    }
    // A patch draw's index buffer replaced the slab's: the next draw binds it again.
    if (world.raster.drawArguments.drawBatch(pass, batch, direct)) {
      slab = -1;
    }
  }
}
