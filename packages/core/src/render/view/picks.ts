// Picks: the pick pass's encoding, and reading its words back, behind the
// one seam call `RenderDevice.encodePicks` (scene/renderSeam.ts). The device
// queues the requests the pick query service hands it
// (scene/query/picks/pickService.ts); the tick's render encodes them in its
// one submission, and each request's readback promise yields the raw words
// or rejects. The renderer never settles a pick.
import { shownWorld } from "../../scene/shownWorld.ts";
import { Globe } from "../../globe/Globe.ts";
import type { ViewFrame } from "./viewFrameData.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import { type PickTick, alongRay } from "../../scene/pick.ts";
import {
  type PickContext,
  type PickWindowRequest,
  type PositionCamera,
  type RawPickWords,
} from "../../scene/query/picks/pickService.ts";
import { destroyGpu } from "../../gpu/deferredDestroys.ts";
import { CanvasTarget } from "../../scene/renderTarget.ts";
import type { CameraRecord } from "../../scene/Camera.ts";
import {
  type CameraLens,
  lensDepth,
  lensStart,
} from "../../scene/projection.ts";
import {
  type PendingDomain,
  encodeDomainPick,
  readDomain,
  standsInForTerrain,
} from "./pickDomain.ts";
import type { EngineRaster } from "./engineRaster.ts";
import { pickedDepth } from "./pickDepth.ts";
import { PICK_PASS_BYTES } from "../layout.ts";

/** @internal Rasterizer side, reading the scene's view ids: encoding picks and reading their answers. */
export interface PickEngine extends Pick<
  Engine,
  "bodyCamera" | "cameras" | "ctx" | "tilesets" | "views"
> {
  readonly raster: Pick<
    EngineRaster,
    | "commandBuffers"
    | "pickDomain"
    | "pickParams"
    | "pickParamsData"
    | "pickReadback"
    | "pickResult"
    | "picks"
    | "queuedPicks"
    | "timer"
    | "viewFrames"
  >;
}

/**
 * Maps a readback buffer for reading, then calls `then`. The mapping is
 * abandoned without error when the engine is destroyed first. `ended` runs
 * once either way, after `then` or after the map failed (an aborted map
 * included), as a `finally`: what a read holds is given back there.
 */
export function whenMapped(
  buffer: GPUBuffer,
  then: () => void,
  ended?: () => void,
): void {
  void buffer
    .mapAsync(GPUMapMode.READ)
    .then(then, (error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        throw error;
      }
    })
    .finally(ended);
}

/** @internal A request `encodePicks` was handed, waiting for its tick's render to encode it. */
export interface QueuedPick {
  readonly view: View;
  readonly request: PickWindowRequest;
  /** What its readback's `mapped` is made of: the only way the renderer answers a request. */
  readonly answer: {
    resolve(words: RawPickWords): void;
    reject(error: unknown): void;
  };
}

/**
 * @internal The device's side of `RenderDevice.encodePicks`: queues each
 * request, for the tick's render to encode, and returns its readback.
 */
export function queuePicks(
  engine: Pick<PickEngine, "raster">,
  view: View,
  requests: readonly PickWindowRequest[],
): { readonly mapped: Promise<RawPickWords> }[] {
  return requests.map((request) => {
    let answer!: QueuedPick["answer"];
    const mapped = new Promise<RawPickWords>((resolve, reject) => {
      answer = { resolve, reject };
    });
    engine.raster.queuedPicks.push({ view, request, answer });
    return { mapped };
  });
}

/** @internal The queued picks of `view`, taken out of the queue. */
export function takeQueued(engine: PickEngine, view: View): QueuedPick[] {
  const queue = engine.raster.queuedPicks;
  const out: QueuedPick[] = [];
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i]!.view === view) {
      out.unshift(...queue.splice(i, 1));
    }
  }
  return out;
}

/**
 * @internal A tick ended, returned or thrown: what it queued (in the queue,
 * or taken by a view's frame for its pick pass) and never submitted fails here, and its buffers end, rather than waiting forever (a
 * throwing tick leaves nothing of its picks behind).
 */
export function failUnsubmitted(engine: PickEngine, error?: unknown): void {
  const reason = error ?? new Error("its tick ended before its readback began");
  for (const queued of engine.raster.queuedPicks.splice(0)) {
    queued.answer.reject(reason);
  }
  // Picks a drawn view's frame took for its pick pass, which a throw ahead
  // of that pass never ran.
  for (const view of engine.views) {
    const frame = engine.raster.viewFrames.get(view);
    if (!frame) {
      continue;
    }
    const taken = frame.picks;
    frame.picks = [];
    for (const queued of taken) {
      queued.answer.reject(reason);
    }
  }
  for (const pick of engine.raster.picks.splice(0)) {
    freeReadbacks(pick, true, true);
    pick.answer.reject(reason);
  }
}

/** @internal A pick the pass encoded, awaiting its readback. */
export interface PendingPick {
  view: View;
  /** The request, as `encodePicks` was handed it. */
  request: PickWindowRequest;
  /** How its readback's promise settles. */
  answer: QueuedPick["answer"];
  /** The camera record the pick used (`PickResult.camera`). */
  cameraRecord: CameraRecord;
  /**
   * The projection the picked image was drawn with: the fit's guard reads
   * its depths as distances (`pickedDepth`).
   */
  lens: CameraLens;
  /**
   * The ID pass's readback; undefined with the pick window's switch on
   * (scene/pickWindow.ts), where the window alone answers (`domain`).
   */
  readback: GPUBuffer | undefined;
  /** What a `View.pickPoint` keeps of its tick. */
  tick: PickTick | undefined;
  /** The body anchor's camera, for a `View.pickPosition`. */
  camera: PositionCamera | undefined;
  /**
   * Translucent terrain the pick stops at, nearer than the GPU's hit or
   * not (`translucentTerrainPick`).
   */
  translucent: { depth: number; featureId: number } | undefined;
  /**
   * The pick variant's pass, for a `View.pickPoint` (the content's own
   * point at the hit), and for terrain placed across a curvilinear map, which it traces
   * in place of `translucent`.
   */
  domain: PendingDomain | undefined;
}

const PICK_PASS: GPUComputePassDescriptor = { label: "pick" };
/** A window sample's feature where nothing was drawn (its targets' clear). */
const NO_FEATURE = 0xffffffff;

/**
 * Environment-map frame at `position`: x = east, y = up, z = −north, the y-up
 * convention CesiumJS 1.x also uses for image-based lighting.
 */
/** An IEEE half-precision float's value. */
export function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exponent = (h >> 10) & 0x1f;
  const fraction = h & 0x3ff;
  if (exponent === 0) {
    return sign * 2 ** -14 * (fraction / 1024);
  }
  if (exponent === 31) {
    return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  }
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/**
 * The terrain regions of the globes in the view's world that a pick's
 * drawn terrain is placed across a curvilinear map for: masks of the slots a pick
 * stops at (below full opacity, unless `pickThrough`) and goes through. The
 * CPU's ray (`translucentTerrainPick`) traces terrain as it is, not as it is
 * drawn, so there the pass stands in for it. Zero without such globes.
 */
function terrainStops(
  engine: PickEngine,
  view: View,
  every = false,
): { stops: number; through: number } {
  let stops = 0;
  let through = 0;
  for (const globe of every
    ? shownGlobes(engine, view)
    : placedGlobes(engine, view)) {
    for (const region of globe.clips.partial) {
      if (region.slot < 0) {
        continue;
      }
      if (region.pickThrough) {
        through |= 1 << region.slot;
      } else {
        stops |= 1 << region.slot;
      }
    }
  }
  return { stops: stops >>> 0, through: through >>> 0 };
}

/** The view's world's shown globes on its body anchor whose anchor is placed across a curvilinear map in the view. */
function placedGlobes(engine: PickEngine, view: View): Globe[] {
  return shownGlobes(engine, view).filter(
    (t) => view.anchorRoute(t.anchor) !== undefined,
  );
}

/** The view's world's shown globes on its body anchor. */
function shownGlobes(engine: PickEngine, view: View): Globe[] {
  return engine.tilesets.filter(
    (t): t is Globe =>
      t instanceof Globe &&
      t.world === view.world &&
      t.show &&
      t.anchor === view.bodyAnchor,
  );
}

/**
 * The params buffer for the next pick in this submission: the pick pass's
 * params are written before the submission runs, so each pick of it has
 * its own (`EngineRaster.pickParams`).
 */
function pickParamsBuffer(engine: PickEngine): GPUBuffer {
  const pool = engine.raster.pickParams;
  const buffer =
    pool.buffers[pool.used] ??
    engine.ctx.device.createBuffer({
      label: "pick.params",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  pool.buffers[pool.used++] = buffer;
  return buffer;
}

/**
 * @internal Encodes a queued request. One that throws as it encodes fails
 * its readback (the service settles the pick with `"failed"`, reported
 * with the kind `"pick"`); the tick goes on.
 */
export function encodeQueued(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  frame: ViewFrame,
  queued: QueuedPick,
): void {
  try {
    encodePick(engine, enc, queued, frame);
  } catch (error) {
    queued.answer.reject(error);
  }
}

/**
 * @internal Encodes a pick: with the pick window's switch on
 * (`RenderContext.pickWindow`, scene/pickWindow.ts), the window alone, which
 * draws the engine's draws (not yet a view's section caps or a render
 * feature's surfaces: a pick sees through them) and the translucent
 * terrain the CPU stood in for (`encodeWindowPick`); without it, the ID pass over the view's ID target
 * and depth, and the window where the pick needs it.
 */
export function encodePick(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  queued: QueuedPick,
  frame: ViewFrame,
): void {
  if (engine.ctx.pickWindow) {
    encodeWindowPick(engine, enc, queued, frame);
    return;
  }
  const { view, request: take } = queued;
  const { device, pipelines } = engine.ctx;
  const { width, height } = frame;
  writePickPixel(engine, take, frame);
  const params = pickParamsBuffer(engine);
  device.queue.writeBuffer(params, 0, engine.raster.pickParamsData);
  const group = device.createBindGroup({
    layout: pipelines.pick.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: frame.idsView },
      { binding: 1, resource: { buffer: params } },
      { binding: 2, resource: { buffer: engine.raster.pickResult } },
      { binding: 3, resource: frame.depthView },
    ],
  });
  const pass = enc.beginComputePass({
    ...PICK_PASS,
    timestampWrites: engine.raster.timer.passWrites("pick"),
  });
  pass.setPipeline(pipelines.pick);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(1);
  pass.end();
  const readback =
    engine.raster.pickReadback.pop() ??
    device.createBuffer({
      size: PICK_PASS_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
  // What the rest of the encode takes and never hands on (the window pass's
  // buffers, this readback) ends if it throws, and isn't leaked.
  try {
    enc.copyBufferToBuffer(
      engine.raster.pickResult,
      0,
      readback,
      0,
      PICK_PASS_BYTES,
    );
    // The pixel's center in NDC, and what the view sees through there (its
    // projection's rays and depth, `Camera.lens`).
    const lens = view.camera.lens(width / height);
    const ndcX = ((engine.raster.pickParamsData[0]! + 0.5) / width) * 2 - 1;
    const ndcY = 1 - ((engine.raster.pickParamsData[1]! + 0.5) / height) * 2;
    const ratio =
      view.target instanceof CanvasTarget ? view.target.pixelRatio : 1;
    // The record the pick used: CSS pixels, the view's render root, the
    // tick's seconds.
    const cameraRecord = view.camera.record(
      width / ratio,
      height / ratio,
      engine.cameras.root(view),
      frame.seconds,
    );
    const point = take.kind === "point";
    engine.raster.picks.push({
      view,
      request: take,
      answer: queued.answer,
      cameraRecord,
      lens,
      readback,
      tick: point
        ? pickTick(engine, view, frame, cameraRecord, lens, ndcX, ndcY)
        : undefined,
      camera:
        take.kind === "position"
          ? positionCamera(engine, view, frame, ratio, lens, ndcX, ndcY)
          : undefined,
      translucent: translucentTerrainPick(engine, view, lens, ndcX, ndcY),
      domain:
        point || placedGlobes(engine, view).length > 0
          ? encodeDomainPick(
              engine,
              enc,
              view,
              frame,
              engine.raster.pickParamsData[0]!,
              engine.raster.pickParamsData[1]!,
              terrainStops(engine, view),
            )
          : undefined,
    });
  } catch (error) {
    destroyGpu(readback);
    throw error;
  }
}

/** The request's pixel, clamped to the frame, into `pickParamsData`' first two words. */
function writePickPixel(
  engine: PickEngine,
  take: PickWindowRequest,
  frame: ViewFrame,
): void {
  engine.raster.pickParamsData[0] = Math.min(
    Math.max(Math.floor(take.x), 0),
    frame.width - 1,
  );
  engine.raster.pickParamsData[1] = Math.min(
    Math.max(Math.floor(take.y), 0),
    frame.height - 1,
  );
}

/**
 * A pick with the pick window's switch on (scene/pickWindow.ts): the window
 * alone, at the pixel's center. It encodes no ID pass and binds neither the
 * view's ID target nor its depth, so it reads nothing the opaque pass left
 * (the ID target isn't stored), in a drawn view's tick and in a pick-only
 * tick alike. It stops at every globe's translucent ground itself (the
 * regions that stop and go through, `terrainStops`), so the CPU's stand-in
 * (`translucentTerrainPick`) isn't asked.
 */
function encodeWindowPick(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  queued: QueuedPick,
  frame: ViewFrame,
): void {
  const { view, request: take } = queued;
  const { width, height } = frame;
  writePickPixel(engine, take, frame);
  const px = engine.raster.pickParamsData[0]!;
  const py = engine.raster.pickParamsData[1]!;
  const lens = view.camera.lens(width / height);
  const ndcX = ((px + 0.5) / width) * 2 - 1;
  const ndcY = 1 - ((py + 0.5) / height) * 2;
  const ratio =
    view.target instanceof CanvasTarget ? view.target.pixelRatio : 1;
  const cameraRecord = view.camera.record(
    width / ratio,
    height / ratio,
    engine.cameras.root(view),
    frame.seconds,
  );
  const point = take.kind === "point";
  const tick = point
    ? pickTick(engine, view, frame, cameraRecord, lens, ndcX, ndcY)
    : undefined;
  const camera =
    take.kind === "position"
      ? positionCamera(engine, view, frame, ratio, lens, ndcX, ndcY)
      : undefined;
  const domain = encodeDomainPick(
    engine,
    enc,
    view,
    frame,
    px,
    py,
    terrainStops(engine, view, true),
  );
  engine.raster.picks.push({
    view,
    request: take,
    answer: queued.answer,
    cameraRecord,
    lens,
    readback: undefined,
    tick,
    camera,
    translucent: undefined,
    domain,
  });
}

/**
 * Ground below full opacity that a pick stops at (a region of
 * `Globe.terrain` without `pickThrough`): the opaque pass the pick reads doesn't hold it,
 * so the drawn terrain is traced on the CPU along the pick's ray, in the
 * tick the pick reads, and its depth and feature are kept to stand in for
 * the GPU's where they are nearer (`resolvePicks`). Undefined without
 * such terrain on the ray. The ray is in true coordinates, so a globe
 * placed across a curvilinear map (drawn exaggerated, as an example) isn't traced
 * here: the pick variant's pass stands in for it (`terrainStops`).
 */
function translucentTerrainPick(
  engine: PickEngine,
  view: View,
  lens: CameraLens,
  ndcX: number,
  ndcY: number,
): { depth: number; featureId: number } | undefined {
  const globes = engine.tilesets.filter(
    (t): t is Globe =>
      t instanceof Globe &&
      t.world === view.world &&
      t.show &&
      t.anchor === view.bodyAnchor &&
      view.anchorRoute(t.anchor) === undefined,
  );
  if (globes.length === 0) {
    return undefined;
  }
  const camera = engine.bodyCamera(view);
  // The ray's origin, where everything drawn on it is at or past (the
  // camera's plane, or an orthographic near plane behind it: `lensStart`),
  // and its direction: along the view axis it is 1 long, so distances along
  // it are the depth's, from the start.
  const start = lensStart(lens);
  const origin = alongRay(camera, lens, ndcX, ndcY, start);
  const x = (ndcX - lens.shiftX) * lens.tanX,
    y = (ndcY - lens.shiftY) * lens.tanY;
  const direction = [0, 1, 2].map(
    (k) => camera.direction[k]! + x * camera.right[k]! + y * camera.up[k]!,
  );
  const id = view.viewSlot?.index;
  const mask = id === undefined ? undefined : 1 << id;
  let best: { depth: number; featureId: number } | undefined;
  for (const globe of globes) {
    const hit = globe.stoppingTerrainHit(origin, direction, mask);
    const along = hit && start + hit.distance;
    if (!hit || !(along! >= lens.near && along! <= lens.far)) {
      continue;
    }
    // The depth buffer's value there (`depthDistance`'s inverse).
    const depth = lensDepth(lens, along!);
    if (best === undefined || depth > best.depth) {
      best = {
        depth,
        featureId:
          hit.draw === undefined ? 0 : shownWorld(view).featureIdOf(hit.draw),
      };
    }
  }
  return best;
}

/**
 * The camera of this tick in the body anchor (as drawn), to turn a
 * `pickPosition`'s depth into a position.
 */
function positionCamera(
  engine: PickEngine,
  view: View,
  frame: ViewFrame,
  ratio: number,
  lens: CameraLens,
  ndcX: number,
  ndcY: number,
): PositionCamera {
  const camera = engine.bodyCamera(view);
  return {
    cameraRecord: camera.record(
      frame.width / ratio,
      frame.height / ratio,
      view.bodyAnchor ?? engine.cameras.root(view),
      frame.seconds,
    ),
    position: Float64Array.from(camera.position),
    direction: Float64Array.from(camera.direction),
    up: Float64Array.from(camera.up),
    right: Float64Array.from(camera.right),
    // The body camera's lens: the view's projection.
    lens: camera.lens(frame.width / frame.height),
    ndcX,
    ndcY,
  };
}

/**
 * What a pick keeps of the tick it reads (`View.pickPoint`, plan 5a's
 * Review Focus 3): the view's camera in render space, its placements, its
 * render root and the scene time, as of the image the pick pass reads. A
 * view picked while idle hasn't moved since that image (its on-demand
 * fingerprint holds its camera and placements), and `frame.seconds` is
 * that image's.
 */
function pickTick(
  engine: PickEngine,
  view: View,
  frame: ViewFrame,
  cameraRecord: CameraRecord,
  lens: CameraLens,
  ndcX: number,
  ndcY: number,
): PickTick {
  const c = view.camera;
  const ratio =
    view.target instanceof CanvasTarget ? view.target.pixelRatio : 1;
  return {
    view,
    world: shownWorld(view),
    root: engine.cameras.root(view),
    seconds: frame.seconds,
    cameraRecord,
    bodyAnchor: view.bodyAnchor,
    placements: view.pickPlacements(),
    camera: {
      position: Float64Array.from(c.position),
      direction: Float64Array.from(c.direction),
      up: Float64Array.from(c.up),
      right: Float64Array.from(c.right),
    },
    lens,
    width: frame.width / ratio,
    height: frame.height / ratio,
    ndcX,
    ndcY,
  };
}

/**
 * @internal Maps each submitted pick's readbacks and answers its readback's
 * promise with the raw words, or rejects it. `rejected` settles once the
 * tick's submission was validated: a rejected one ran none of the pick's
 * commands, so what its readback holds is stale and is never read. A
 * readback whose map failed (or whose submission was rejected) is destroyed
 * through `destroyGpu`, never reused; the pick's own words never settle it
 * here.
 */
export function resolvePicks(
  engine: PickEngine,
  picks: readonly PendingPick[],
  rejected: Promise<GPUError | null> = Promise.resolve(null),
): void {
  for (const pick of picks) {
    const { answer, readback } = pick;
    // What `read` has given back to the pools, so a throw frees only the rest.
    let pooled = false;
    let domainRead = false;
    const context = (): PickContext => ({
      cameraRecord: pick.cameraRecord,
      ...(pick.tick && { tick: pick.tick }),
      ...(pick.camera && { camera: pick.camera }),
    });
    // The pick window's switch on (`encodeWindowPick`): the window's sample
    // is the answer. Its feature is the ID target's word (the global
    // feature ID, 0 for a draw without pick IDs) and its depth is at the
    // pixel's center; nothing drawn reads as 0 and 0, as the target does.
    const readWindow = (): RawPickWords => {
      const sample = pick.domain && readDomain(engine, pick.domain);
      domainRead = true;
      pooled = true;
      const drawn = sample !== undefined && sample.depth > 0;
      return {
        word: drawn && sample.feature !== NO_FEATURE ? sample.feature : 0,
        depth: drawn ? sample.depth : 0,
        sample,
        context: context(),
      };
    };
    const read = (): RawPickWords => {
      if (!readback) {
        return readWindow();
      }
      const words = new Uint32Array(readback.getMappedRange());
      let word = words[0]!;
      // The depth at the pixel's center, where the position is placed
      // (`corePick`): sample 0's is 0.4 px from it.
      let depth = pickedDepth(words, pick.lens);
      readback.unmap();
      // What the pick variant's pass read, if it ran (the content's own
      // point at the hit; terrain drawn across a curvilinear map).
      const sample = pick.domain && readDomain(engine, pick.domain);
      domainRead = true;
      // Translucent terrain nearer than what the opaque pass holds
      // (reverse-Z: nearer is greater) stands in for it. Its depth, traced
      // along the center's ray, and the variant's (single-sampled, at the
      // window's middle pixel's center) are at the pixel's center too, so
      // the fitted depth, not sample 0's, is the one to compare. A near tie
      // (the same ground both ways, or a fit that fell back to sample 0's
      // depth, 0.4 px off) can go either way, as with sample 0's before.
      const translucent = pick.translucent;
      if (translucent && translucent.depth > depth) {
        word = translucent.featureId;
        depth = translucent.depth;
      }
      // Where the terrain is drawn across a curvilinear map, the CPU can't trace it:
      // the variant's pass, which draws it as drawn, stands in.
      if (
        pick.domain &&
        sample &&
        standsInForTerrain(pick.domain, sample, depth)
      ) {
        word = sample.feature;
        depth = sample.depth;
      }
      engine.raster.pickReadback.push(readback);
      pooled = true;
      return { word, depth, sample, context: context() };
    };
    // Both mapped before either is read, as the pass wrote them together.
    // A `mapAsync` that throws on the call (a destroyed or lost device)
    // rejects like one that fails later.
    const domain = pick.domain;
    let mapped: Promise<unknown>;
    try {
      mapped = !readback
        ? domain
          ? domain.readback.mapAsync(GPUMapMode.READ)
          : Promise.resolve()
        : domain
          ? domain.readback
              .mapAsync(GPUMapMode.READ)
              .then(() => readback.mapAsync(GPUMapMode.READ))
          : readback.mapAsync(GPUMapMode.READ);
    } catch (error) {
      mapped = Promise.reject(error);
    }
    void mapped
      .then(() => rejected)
      .then((invalid) => {
        if (invalid) {
          throw new Error(
            `its tick's submission was rejected: ${invalid.message}`,
          );
        }
        return read();
      })
      .then(answer.resolve, (error: unknown) => {
        // A map that failed (an aborted one, at teardown, included), a read
        // that threw, or a submission that never ran: what hasn't been
        // given back ends here, and isn't reused.
        freeReadbacks(pick, !pooled, !domainRead);
        answer.reject(error);
      });
  }
}

/**
 * Destroys a pick's buffers through `destroyGpu`, never to be reused (a
 * destroy unmaps a mapped one): its readback when `own`, and its window
 * pass's readback and the buffers made for it when `domain`.
 */
function freeReadbacks(pick: PendingPick, own: boolean, domain: boolean): void {
  if (own && pick.readback) {
    destroyGpu(pick.readback);
  }
  if (domain && pick.domain) {
    destroyGpu(pick.domain.readback);
    for (const buffer of pick.domain.disposables) {
      destroyGpu(buffer);
    }
  }
}

/**
 * Encodes the picks of the views that don't draw this tick (`drawn`, a
 * mask of view bits) from their last frame's feature IDs and depth, which
 * still show what is on screen: just the pick pass, no render (hovering
 * picks on every pointer move), into `enc`, the tick's one encoder.
 * Returns whether it encoded any.
 * @internal
 */
export function encodeIdlePicks(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  drawn: number,
): boolean {
  let encoded = false;
  for (const view of engine.views) {
    const slot = view.viewSlot;
    if (slot !== undefined && (drawn & (1 << slot.index)) !== 0) {
      continue;
    }
    const frame = engine.raster.viewFrames.get(view);
    for (const queued of takeQueued(engine, view)) {
      if (!frame?.rendered) {
        // No last image to read: the service only hands a pick to a view
        // that has one or draws.
        queued.answer.reject(new Error("the view has no image to pick from"));
        continue;
      }
      encodeQueued(engine, enc, frame, queued);
      encoded = true;
    }
  }
  return encoded;
}
