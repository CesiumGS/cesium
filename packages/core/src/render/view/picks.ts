// Picks: the pick pass's encoding, and reading its words back. The renderer
// never settles a pick: it takes each tick's requests from the pick query
// service (scene/query/picks/pickService.ts) and reports what it read, or
// what failed, through the service's sink.
import { Globe } from "../../globe/Globe.ts";
import type { ViewFrame } from "./viewFrameData.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import { type PickTick, alongRay } from "../../scene/pick.ts";
import {
  type PickContext,
  type PickTake,
  type PositionCamera,
  type RawPick,
  PICKS_PER_TICK,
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
import type { EngineScene } from "../../scene/engineScene.ts";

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
    | "timer"
    | "viewFrames"
    | "viewStaging"
  >;
  readonly scene: Pick<EngineScene, "viewIds">;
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

/** @internal A pick the pass encoded, awaiting its readback. */
export interface PendingPick {
  view: View;
  /** The request, as the pick query service handed it over: it reports through `take.sink`. */
  take: PickTake;
  /** The camera record the pick used (`PickResult.camera`). */
  cameraRecord: CameraRecord;
  readback: GPUBuffer;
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
const PICK_ENCODER: GPUCommandEncoderDescriptor = { label: "pick" };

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
): { stops: number; through: number } {
  let stops = 0;
  let through = 0;
  for (const globe of placedGlobes(engine, view)) {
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
  return engine.tilesets.filter(
    (t): t is Globe =>
      t instanceof Globe &&
      t.world === view.world &&
      t.show &&
      t.anchor === view.bodyAnchor &&
      view.anchorRoute(t.anchor) !== undefined,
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
 * @internal Encodes a request the pick query service handed over. One that
 * throws as it encodes fails through the service's sink (the pick settles
 * with `"failed"`, reported with the kind `"pick"`); the tick goes on.
 */
export function encodeTaken(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  view: View,
  frame: ViewFrame,
  take: PickTake,
  inTick = true,
): void {
  try {
    encodePick(engine, enc, view, frame, take, inTick);
  } catch (error) {
    take.sink.fail(take.id, error);
  }
}

/** @internal */
export function encodePick(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  view: View,
  frame: ViewFrame,
  take: PickTake,
  inTick = true,
): void {
  const { device, pipelines } = engine.ctx;
  const { width, height } = frame;
  engine.raster.pickParamsData[0] = Math.min(
    Math.max(Math.floor(take.x), 0),
    width - 1,
  );
  engine.raster.pickParamsData[1] = Math.min(
    Math.max(Math.floor(take.y), 0),
    height - 1,
  );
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
      size: 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
  enc.copyBufferToBuffer(engine.raster.pickResult, 0, readback, 0, 16);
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
    take,
    cameraRecord,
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
            inTick,
            terrainStops(engine, view),
          )
        : undefined,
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
  const id = engine.scene.viewIds.get(view);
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
          hit.draw === undefined ? 0 : view.world.featureIdOf(hit.draw),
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
    world: view.world,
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
 * @internal Maps each encoded pick's readbacks and reports what they hold
 * through the pick query service's sink: `mapping` now, then `complete`
 * with the raw word, depth and window sample, or `fail`. A readback whose
 * map failed is destroyed through `destroyGpu`, never reused; the pick's
 * own words never settle it here.
 */
export function resolvePicks(engine: PickEngine, picks: PendingPick[]): void {
  for (const pick of picks) {
    const { take, readback } = pick;
    take.sink.mapping(take.id);
    // What `read` has given back to the pools, so a throw frees only the rest.
    let pooled = false;
    let domainRead = false;
    const read = (): RawPick => {
      const words = new Uint32Array(readback.getMappedRange());
      let word = words[0]!;
      let depth = new Float32Array(words.buffer, 4, 1)[0]!;
      readback.unmap();
      // What the pick variant's pass read, if it ran (the content's own
      // point at the hit; terrain drawn across a curvilinear map).
      const sample = pick.domain && readDomain(engine, pick.domain);
      domainRead = true;
      // Translucent terrain nearer than what the opaque pass holds
      // (reverse-Z: nearer is greater) stands in for it.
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
      const context: PickContext = {
        cameraRecord: pick.cameraRecord,
        ...(pick.tick && { tick: pick.tick }),
        ...(pick.camera && { camera: pick.camera }),
      };
      return { word, depth, sample, context };
    };
    // Both mapped before either is read, as the pass wrote them together.
    const domain = pick.domain;
    const mapped = domain
      ? domain.readback
          .mapAsync(GPUMapMode.READ)
          .then(() => readback.mapAsync(GPUMapMode.READ))
      : readback.mapAsync(GPUMapMode.READ);
    void mapped.then(
      () => {
        let raw: RawPick;
        try {
          raw = read();
        } catch (error) {
          // A read that threw: what it hadn't given back ends here, as a
          // failed map's buffers do.
          freeReadbacks(pick, !pooled, !domainRead);
          take.sink.fail(take.id, error);
          return;
        }
        take.sink.complete(take.id, raw);
      },
      (error: unknown) => {
        // A map that failed (an aborted one, at teardown, included): its
        // buffers end here and aren't reused.
        freeReadbacks(pick, true, true);
        take.sink.fail(take.id, error);
      },
    );
  }
}

/**
 * Destroys a pick's buffers through `destroyGpu`, never to be reused (a
 * destroy unmaps a mapped one): its readback when `own`, and its window
 * pass's readback and the buffers made for it when `domain`.
 */
function freeReadbacks(pick: PendingPick, own: boolean, domain: boolean): void {
  if (own) {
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
 * Encodes the picks of the views that don't render this tick from their
 * last frame's feature IDs and depth, which still show what is on screen:
 * just the pick pass, no render (hovering picks on every pointer move).
 * Each view's requests come from the pick query service, up to
 * `PICKS_PER_TICK`, in one submission.
 * @internal
 */
export function serveIdlePick(
  engine: PickEngine & Pick<Engine, "pickService">,
  rendering: ReadonlySet<View>,
): void {
  const views = engine.views;
  let encoder: GPUCommandEncoder | undefined;
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    const frame = engine.raster.viewFrames.get(view);
    if (
      rendering.has(view) ||
      !frame?.rendered ||
      !engine.pickService.wants(view)
    ) {
      continue;
    }
    if (!encoder) {
      engine.raster.pickParams.used = 0;
      encoder = engine.ctx.device.createCommandEncoder(PICK_ENCODER);
    }
    for (const take of engine.pickService.take(view, PICKS_PER_TICK)) {
      encodeTaken(engine, encoder, view, frame, take, false);
    }
  }
  if (!encoder) {
    return;
  }
  engine.raster.commandBuffers[0] = encoder.finish();
  engine.ctx.device.queue.submit(engine.raster.commandBuffers);
  resolvePicks(engine, engine.raster.picks);
  engine.raster.picks.length = 0;
}
