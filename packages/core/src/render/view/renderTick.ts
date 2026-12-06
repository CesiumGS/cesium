// One tick's GPU work: every view's blocks and graph, encoded and submitted.
import { shownWorld } from "../../scene/shownWorld.ts";
import { destroyGpu } from "../../gpu/deferredDestroys.ts";
import { updateEnvironment } from "./environment.ts";
import { updateExposure, adaptExposure } from "./exposure.ts";
import {
  encodeIdlePicks,
  failUnsubmitted,
  resolvePicks,
  takeQueued,
  whenMapped,
  halfToFloat,
} from "./picks.ts";
import { readOcclusion } from "./occlusionPass.ts";
import { readListCounts, writeTranslucency } from "./translucency.ts";
import { writeClips } from "./clipTable.ts";
import { writeView } from "./viewBlocks.ts";
import { viewFrameFor } from "./viewFrame.ts";
import type {
  PersistentImage,
  TargetFrame,
  WorldFrame,
} from "./viewFrameData.ts";
import { gpuWorkEnabled, takeGpuWork } from "../../gpu/GpuWork.ts";
import {
  addGeometry,
  resetGeometry,
  geometryTotals,
  worldGeometry,
} from "./geometryStats.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import type { World } from "../../scene/World.ts";
import type { PixelRect, RenderTarget } from "../../scene/renderTarget.ts";
import { SHADOWS_STRIDE } from "../../scene/shadows.ts";
import { updateTilesets } from "../../scene/tileSelection.ts";
import type { EngineRaster } from "./engineRaster.ts";
import type { EngineScene } from "../../scene/engineScene.ts";
import { SlotKey } from "../../scene/containment.ts";

/**
 * A view's last presented image while it shares its target on demand (rule
 * 5: on the view). Its texture ends through `dropPersistent`.
 */
const PERSISTENT = new SlotKey<PersistentImage>("persistent image");
/** A world's prepared tick (its bundle), once a tick (rule 5: on the world). */
const WORLD_FRAME = new SlotKey<WorldFrame>("world frame");

/** Rasterizer side: one tick's targets and what persists between ticks. */
export interface TickTargetEngine extends Pick<
  Engine,
  "ctx" | "stats" | "worlds"
> {
  readonly raster: Pick<EngineRaster, "targets">;
}

/** Crosses the sides: one tick's GPU work, updating what the scene selects first. */
export interface RenderTickEngine extends Pick<
  Engine,
  | "bodyCamera"
  | "cameras"
  | "clamping"
  | "ctx"
  | "gpu"
  | "links"
  | "maximumUploadBytesPerFrame"
  | "minimumUploadBytesPerFrame"
  | "occlusionCulling"
  | "occlusionFeedback"
  | "reportError"
  | "reportDeepLighting"
  | "reportFarAnchors"
  | "stats"
  | "skyInputs"
  | "tilesets"
  | "treeBuildMsPerFrame"
  | "uploadBytesPerFrame"
  | "viewBit"
  | "views"
  | "worlds"
> {
  readonly raster: Pick<
    EngineRaster,
    | "adaptData"
    | "adaptSampler"
    | "captures"
    | "cascadeData"
    | "cascadeDataU32"
    | "cascadeStaging"
    | "cascades"
    | "cityLightPlaces"
    | "cityLightRead"
    | "cityLightSeen"
    | "cityLights"
    | "commandBuffers"
    | "compositeClear"
    | "compositePass"
    | "copyDestination"
    | "copySource"
    | "darkProbe"
    | "depthRanges"
    | "compositedTargets"
    | "frameNumber"
    | "fxaaData"
    | "fxaaSampler"
    | "glareKernels"
    | "hdrReads"
    | "lightData"
    | "lightStaging"
    | "listCountPending"
    | "listCounts"
    | "listNodes"
    | "listWalksCut"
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
    | "raysCounted"
    | "shadowData"
    | "shadowStaging"
    | "sky"
    | "targets"
    | "timer"
    | "translucentData"
    | "translucentDummies"
    | "viewBlock"
    | "viewCityLight"
    | "viewData"
    | "viewDataU32"
    | "viewFrames"
    | "viewStaging"
  >;
  readonly scene: Pick<
    EngineScene,
    | "revisions"
    | "aheadCamera"
    | "anchorEyes"
    | "budgetFilled"
    | "cameraTick"
    | "frameIntervalCount"
    | "frameIntervals"
    | "lastUpdateAt"
    | "lastUpdateInterval"
    | "selectionAhead"
    | "selectionCascades"
    | "selections"
    | "clock"
    | "styleTime"
    | "fixStyleTime"
    | "beginRender"
    | "transitionSeconds"
    | "tilesetRotation"
    | "uploadBudget"
    | "uploadsWaiting"
  >;
}

const FRAME_ENCODER: GPUCommandEncoderDescriptor = { label: "frame" };

/**
 * `tilesetsUpdated`: the tick already ran selection this tick.
 * `targets`: render only the views on these targets (on demand), and on a
 * target shared by several views only `dirtyViews`, a mask of view bits
 * (the others are copied from their last image).
 */
export function render(
  engine: RenderTickEngine,
  tilesetsUpdated: boolean,
  targets?: ReadonlySet<RenderTarget>,
  dirtyViews?: number,
): void {
  // What host code frees while the tick records (a post stage's `perView`
  // revoking a render feature or destroying a world) is destroyed after
  // the tick's submit, which binds it (gpu/deferredDestroys.ts).
  engine.ctx.destroys.begin();
  let failed = false;
  let failure: unknown;
  try {
    recordAndSubmit(engine, tilesetsUpdated, targets, dirtyViews);
  } catch (error) {
    failed = true;
    failure = error;
  }
  // What the tick queued and never submitted fails with it, and nothing of
  // its picks is left for the next tick to read.
  failUnsubmitted(engine, failed ? failure : undefined);
  endDestroys(engine, failed);
  if (failed) {
    throw failure;
  }
}

/**
 * Ends the tick's deferred destroys. The tick's own error comes first: a
 * destroy that fails after it never replaces it, and goes to the engine's
 * errors instead of being lost (CS-1318).
 */
function endDestroys(
  engine: Pick<RenderTickEngine, "ctx">,
  tickFailed: boolean,
): void {
  try {
    engine.ctx.destroys.end();
  } catch (error) {
    if (!tickFailed) {
      throw error;
    }
    engine.ctx.errors.report(
      "resource",
      `a destroy after a failed tick failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * A tick of picks only: the views that don't draw are picked from their
 * last images, in one submission, inside the deferred destroys as any tick
 * is (what host code frees while it records ends after its submit).
 */
export function renderPicks(engine: RenderTickEngine): void {
  engine.ctx.destroys.begin();
  let failed = false;
  let failure: unknown;
  try {
    const encoder = engine.ctx.device.createCommandEncoder(PICK_ENCODER);
    engine.raster.pickParams.used = 0;
    if (encodeIdlePicks(engine, encoder, NO_VIEWS)) {
      submitPicks(engine, encoder);
    }
  } catch (error) {
    failed = true;
    failure = error;
  }
  failUnsubmitted(engine, failed ? failure : undefined);
  endDestroys(engine, failed);
  if (failed) {
    throw failure;
  }
}

const PICK_ENCODER: GPUCommandEncoderDescriptor = { label: "pick" };
/** The views a pick-only tick draws: none (a mask of view bits). */
const NO_VIEWS = 0;

/**
 * Submits `encoder` (the tick's one command buffer) and answers the picks
 * it holds once their readbacks map. A rejected submission is reported once
 * and fails them: none of its commands ran.
 */
function submitPicks(
  engine: RenderTickEngine,
  encoder: GPUCommandEncoder,
  timed = false,
): void {
  const { device } = engine.ctx;
  engine.raster.commandBuffers[0] = encoder.finish();
  // A rejected submit draws nothing: report it and bind the worlds again
  // from their state, rather than repeat a black frame unexplained.
  device.pushErrorScope("validation");
  device.queue.submit(engine.raster.commandBuffers);
  const rejected = device.popErrorScope().then((error) => {
    if (error) {
      frameRejected(engine, error);
    }
    return error;
  });
  if (timed) {
    engine.raster.timer.afterSubmit();
    engine.raster.pool.endFrame();
  }
  const picks = engine.raster.picks.splice(0);
  if (picks.length > 0) {
    resolvePicks(engine, picks, rejected);
  }
}

/**
 * Whether the view draws: it's enabled, and the world it shows
 * (`shownWorld`) is on the render context, not one a lost device took (the
 * world's content lived only there, CS-1645).
 */
function drawsOn(engine: Pick<RenderTickEngine, "ctx">, view: View): boolean {
  return view.enabled && shownWorld(view).ctx === engine.ctx;
}

/**
 * Fails the `readHdr`s waiting on an enabled view that doesn't draw because
 * its world was on a lost device (`drawsOn`): no render answers them, and
 * every call settles (CS-1469). Like a pick there, each fails, naming the
 * loss; the view's later reads are answered once it has a world made since.
 */
function failStaleReads(view: View): void {
  const ids = [
    ...view.pendingHdrReads.splice(0),
    ...view.pendingGlareReads.splice(0),
  ];
  for (const id of ids) {
    view.hdrReads.fail(
      id,
      new Error(
        "View.readHdr: the view's world was made on a lost GPU device: give the view a world made since",
      ),
    );
  }
}

/** The tick itself: `render` without the deferred destroys around it. */
function recordAndSubmit(
  engine: RenderTickEngine,
  tilesetsUpdated: boolean,
  targets?: ReadonlySet<RenderTarget>,
  dirtyViews?: number,
): void {
  const start = performance.now();
  engine.scene.beginRender(start);
  // The clock's hourly rebase: the views' time and every record's transition
  // and fade starts move together, before this render's blocks are written.
  const shift = engine.scene.clock.rebase(start);
  if (shift > 0) {
    for (const world of engine.worlds) {
      world.rebaseClock(shift);
    }
  }
  // The style time, once for this render: view blocks and model pools read it.
  engine.scene.fixStyleTime(start);
  engine.scene.cameraTick++;
  engine.stats.idle = false;
  // Custom shaders' uniforms changed since the tick (or no tick ran);
  // the tick still sees what changed for its views.
  engine.ctx.shaderBindings.flush(false);
  engine.stats.framesRendered++;
  const device = engine.ctx.device;
  const stamp = ++engine.raster.frameNumber;

  // Acquire each target first: acquiring a canvas resizes it to its CSS
  // size, and every view rectangle below (selection, frame graphs,
  // viewport/scissor) must use this frame's size, not last frame's.
  const views = engine.views;
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    if (view.enabled && !drawsOn(engine, view)) {
      failStaleReads(view);
    }
    if (!drawsOn(engine, view) || (targets && !targets.has(view.target))) {
      continue;
    }
    const target = targetFrame(engine, view.target);
    if (target.stamp !== stamp) {
      target.stamp = stamp;
      target.view = view.target.acquire(device, engine.ctx.outputFormat);
      target.clearedBy = undefined;
    }
  }

  const links = engine.links;
  for (let i = 0; i < links.length; i++) {
    links[i]!.evaluate();
  }
  if (!tilesetsUpdated) {
    updateTilesets(engine, () => true);
  }

  // Which views draw (a mask of view bits). On demand, a target shared by
  // several enabled views, counted this tick, is composited: each view
  // presents into its own persistent image, only dirty views (or ones
  // without a current image) re-render, and every view's image is copied
  // into the target in view order. Otherwise views draw straight into their
  // target. The pool's count (every view added) governs only how long the
  // target's state lives: a disabled view doesn't draw, so it doesn't make
  // its target shared.
  const shared = engine.raster.compositedTargets;
  shared.clear();
  let drawn = 0;
  if (targets && dirtyViews !== undefined) {
    const pool = engine.raster.targets;
    for (const target of pool.keys()) {
      pool.get(target)!.enabledViews = 0;
    }
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      // A view whose world a lost device took doesn't draw (`drawsOn`).
      const frame = drawsOn(engine, view) ? pool.get(view.target) : undefined;
      if (frame && ++frame.enabledViews === 2) {
        if (targets.has(view.target) && view.target.texture) {
          shared.add(view.target);
        }
      }
    }
  }
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    if (!drawsOn(engine, view) || (targets && !targets.has(view.target))) {
      continue;
    }
    const bit = viewMask(view);
    if (shared.has(view.target)) {
      const rect = view.pixelRect();
      const image = persistentImage(engine, view, rect.width, rect.height);
      if (!image.valid || (dirtyViews! & bit) !== 0) {
        drawn |= bit;
      }
    } else {
      drawn |= bit;
      dropPersistent(engine, view);
    }
  }

  // Each drawn view's graph first: building it asks render features for
  // their passes (render/features/registry.ts), and what they change in
  // their worlds then lands before any world prepares its tick. Each
  // view's rectangle, by its view number.
  const rects: (Readonly<PixelRect> | undefined)[] = [];
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    if ((drawn & viewMask(view)) === 0) {
      continue;
    }
    const image = shared.has(view.target)
      ? view.slots.get(PERSISTENT)
      : undefined;
    const rect = image ? image.rect : view.pixelRect();
    rects[view.viewSlot!.index] = rect;
    viewFrameFor(engine, view, rect);
  }

  // Assign each drawn view a slot (the first view drawn into a target
  // clears it) and prepare each world once.
  let slots = 0;
  const geometry = engine.stats.geometry;
  resetGeometry(geometry);
  let pixels = 0;
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    if ((drawn & viewMask(view)) === 0) {
      continue;
    }
    const image = shared.has(view.target)
      ? view.slots.get(PERSISTENT)
      : undefined;
    const rect = rects[view.viewSlot!.index]!;
    const frame = viewFrameFor(engine, view, rect);
    frame.slot = slots;
    // What this tick's frame goes without, asked afresh (`featureReady`).
    frame.kernelGaps.clear();
    addGeometry(geometry, worldGeometry(shownWorld(view)));
    pixels += rect.width * rect.height;
    // Every frame takes the view's exposure as it is now: only the
    // on-demand check computed it, so `renderFrame()` and the continuous
    // loop drew with a stale scale (a fixed exposure set later never
    // applied; automatic exposure never moved).
    updateExposure(view);
    writeView(engine, view, slots, rect);
    writeClips(engine, view, frame);
    updateEnvironment(engine, view);
    slots++;

    if (image) {
      frame.clearTarget = true;
      frame.graph.setImported(frame.output, image.view);
      image.valid = true;
    } else {
      const target = targetFrame(engine, view.target);
      frame.clearTarget = target.clearedBy === undefined;
      if (frame.clearTarget) {
        target.clearedBy = view;
      }
      frame.graph.setImported(frame.output, target.view!);
    }

    const world = worldFrame(shownWorld(view));
    if (world.stamp !== stamp) {
      world.stamp = stamp;
      world.bundle = shownWorld(view).prepareFrame();
    }
    frame.bundle =
      (frame.clipBytes > 0 && shownWorld(view).clippedBundle("opaque")) ||
      world.bundle;
    // After the world's transforms are resolved for the frame.
    writeTranslucency(engine, view);
  }
  // The views' and cascades' blocks went up as they were written
  // (`writeView`, `writeShadows`: each to its anchor table's used slots).
  device.queue.writeBuffer(
    engine.raster.shadowStaging,
    0,
    engine.raster.shadowData,
    0,
    (slots * SHADOWS_STRIDE) / 4,
  );

  const encoder = device.createCommandEncoder(FRAME_ENCODER);
  engine.raster.pickParams.used = 0;
  engine.raster.timer.tag = engine.stats.tick;
  engine.raster.timer.beginFrame();
  engine.raster.timer.startMarker(encoder);
  // The picks of views that don't draw, from their last images.
  encodeIdlePicks(engine, encoder, drawn);
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    if ((drawn & viewMask(view)) !== 0) {
      const frame = engine.raster.viewFrames.get(view)!;
      // The view's picks for this tick, oldest first (`encodePicks` queued
      // them), encoded by its graph's pick pass.
      frame.picks = takeQueued(engine, view);
      // The scene time of this image, for its picks (also idle ones).
      frame.seconds = engine.cameras.clock(shownWorld(view))?.seconds ?? 0;
      frame.graph.execute(encoder);
      frame.rendered = true;
    }
  }
  // Composite shared targets: clear, then each view's image in view order
  // (an inset lands over the view it overlaps).
  for (const target of shared) {
    engine.raster.compositeClear.view = targetFrame(engine, target).view!;
    encoder.beginRenderPass(engine.raster.compositePass).end();
    engine.raster.copyDestination.texture = target.texture!;
    const origin = engine.raster.copyDestination.origin as GPUOrigin3DDict;
    for (let i = 0; i < views.length; i++) {
      const view = views[i]!;
      const image =
        drawsOn(engine, view) && view.target === target
          ? view.slots.get(PERSISTENT)
          : undefined;
      if (!image) {
        continue;
      }
      const rect = view.pixelRect();
      engine.raster.copySource.texture = image.texture;
      origin.x = rect.x;
      origin.y = rect.y;
      encoder.copyTextureToTexture(
        engine.raster.copySource,
        engine.raster.copyDestination,
        [image.rect.width, image.rect.height],
      );
    }
  }
  engine.raster.timer.endFrame(encoder);
  submitPicks(engine, encoder, true);
  for (const meter of engine.raster.meters.splice(0)) {
    whenMapped(meter.readback, () => {
      const [sum, count, rodSum, rodCount] = new Float32Array(
        meter.readback.getMappedRange(),
      );
      destroyGpu(meter.readback);
      meter.scratch.forEach((b) => destroyGpu(b));
      adaptExposure(
        meter.view,
        count! > 0 ? 2 ** (sum! / count!) : undefined,
        rodCount! > 0 ? 2 ** (rodSum! / rodCount!) : undefined,
      );
    });
  }
  for (const range of engine.raster.depthRanges.splice(0)) {
    whenMapped(range.readback, () => {
      const [near, far] = new Float32Array(range.readback.getMappedRange());
      destroyGpu(range.readback);
      range.scratch.forEach((b) => destroyGpu(b));
      range.frame.rangePending = false;
      // Nothing but sky: no range.
      range.frame.depthRange =
        far! > 0 && near! <= far! ? { near: near!, far: far! } : undefined;
    });
  }
  readOcclusion(engine.raster.occlusionReads, () =>
    engine.scene.revisions.bump("occlusion"),
  );
  // The occlusion cull's counters (occlusionCull.ts), a figure for the inspector.
  for (let i = 0; i < views.length; i++) {
    engine.raster.viewFrames.get(views[i]!)?.cull?.afterSubmit();
  }
  for (const readback of engine.raster.listCounts.splice(0)) {
    whenMapped(readback, () => {
      const words = new Uint32Array(readback.getMappedRange().slice(0));
      destroyGpu(readback);
      readListCounts(engine.raster, words, () =>
        engine.scene.revisions.bump("translucency"),
      );
    });
  }
  // Each `readHdr` settles here (CS-1469): with its image, or with why its
  // readback failed (a lost device's aborted map, a read that throws).
  for (const read of engine.raster.hdrReads.splice(0)) {
    const fail = (error: unknown) => {
      destroyGpu(read.buffer);
      for (const id of read.ids) {
        read.ops.fail(
          id,
          new Error(
            `View.readHdr: its readback failed (${error instanceof Error ? error.message : String(error)})`,
            { cause: error },
          ),
        );
      }
    };
    let mapped: Promise<undefined>;
    try {
      mapped = read.buffer.mapAsync(GPUMapMode.READ);
    } catch (error) {
      fail(error);
      continue;
    }
    mapped
      .then(() => {
        const halves = new Uint16Array(read.buffer.getMappedRange());
        const data = new Float32Array(read.width * read.height * 4);
        const rowHalves = read.bytesPerRow / 2;
        const unexpose = 1 / read.exposure;
        for (let y = 0; y < read.height; y++) {
          for (let i = 0; i < read.width * 4; i++) {
            const value = halfToFloat(halves[y * rowHalves + i]!);
            data[y * read.width * 4 + i] =
              i % 4 === 3 ? value : value * unexpose;
          }
        }
        read.buffer.unmap();
        destroyGpu(read.buffer);
        const image = { width: read.width, height: read.height, data };
        for (const id of read.ids) {
          read.ops.settle(id, image);
        }
      })
      .catch(fail);
  }

  const elapsed = performance.now() - start;
  engine.stats.cpuMs =
    engine.stats.cpuMs === 0
      ? elapsed
      : engine.stats.cpuMs * 0.9 + elapsed * 0.1;
  engine.stats.lastCpuMs = elapsed;
  engine.stats.gpuMs = engine.raster.timer.milliseconds;
  engine.stats.gpuSpanMs = engine.raster.timer.spanMilliseconds;
  engine.stats.gpuWallMs = engine.raster.timer.wallMilliseconds;
  engine.stats.gpuIntervalMs = engine.raster.timer.intervalMilliseconds;
  engine.stats.gpuInFrameUntimedMs =
    engine.raster.timer.inFrameUntimedMilliseconds;
  engine.stats.gpuBetweenFramesMs =
    engine.raster.timer.betweenFramesMilliseconds;
  if (gpuWorkEnabled()) {
    engine.stats.work = takeGpuWork();
  }
  engine.stats.views = slots;
  for (let i = 0; i < engine.worlds.length; i++) {
    engine.worlds[i]!.changedViews = 0;
  }
  let draws = 0;
  let batches = 0;
  for (let i = 0; i < engine.worlds.length; i++) {
    draws += engine.worlds[i]!.recordCount;
    batches += engine.worlds[i]!.batchCount;
  }
  engine.stats.draws = draws;
  engine.stats.batches = batches;
  const triangles = geometryTotals(geometry).triangles;
  engine.stats.triangles = triangles;
  let rays = 0;
  for (let i = 0; i < engine.worlds.length; i++) {
    rays += engine.worlds[i]!.raysCast;
  }
  engine.stats.raysCast = rays - (engine.raster.raysCounted ?? rays);
  engine.raster.raysCounted = rays;
  engine.stats.trianglesPerPixel = pixels > 0 ? triangles / pixels : 0;
}

/** A view's persistent image at its current size (recreated on resize). */
function persistentImage(
  engine: TickTargetEngine,
  view: View,
  width: number,
  height: number,
): PersistentImage {
  let image = view.slots.get(PERSISTENT);
  if (!image || image.rect.width !== width || image.rect.height !== height) {
    destroyGpu(image?.texture);
    const texture = engine.ctx.device.createTexture({
      label: "view.image",
      size: [width, height],
      format: engine.ctx.outputFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    image = {
      texture,
      view: texture.createView(),
      rect: { x: 0, y: 0, width, height },
      valid: false,
    };
    view.slots.set(PERSISTENT, image);
  }
  return image;
}

/**
 * Ends a view's persistent image: when it stops sharing its target on
 * demand, and when the view is removed (`ViewRenderer.destroy`).
 */
export function dropPersistent(_engine: TickTargetEngine, view: View): void {
  const image = view.slots.get(PERSISTENT);
  if (image) {
    destroyGpu(image.texture);
    view.slots.delete(PERSISTENT);
  }
}

/** A view's bit in this tick's masks of views (`Engine.viewBit`). */
function viewMask(view: View): number {
  const slot = view.viewSlot;
  return slot === undefined ? 0 : 1 << slot.index;
}

/** The target's shared state, from the target pool (its views hold it). */
function targetFrame(
  engine: TickTargetEngine,
  target: RenderTarget,
): TargetFrame {
  const frame = engine.raster.targets.get(target);
  if (!frame) {
    throw new Error(
      "render: a view draws to a target it never acquired (`EngineRaster.acquireTarget`).",
    );
  }
  return frame;
}

function worldFrame(world: World): WorldFrame {
  return world.slots.getOrMake(WORLD_FRAME, () => ({
    stamp: 0,
    bundle: undefined,
  }));
}

function frameRejected(engine: TickTargetEngine, error: GPUError): void {
  engine.stats.rejectedFrames++;
  engine.ctx.errors.report(
    "frame",
    `the GPU rejected a frame, which drew nothing: ${error.message}`,
  );
  for (const world of engine.worlds) {
    world.rebind();
  }
}
