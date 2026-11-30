// Picks: the pick pass's encoding, and reading its answers back into a tick's
// camera and placements.
import { Globe } from "../../globe/Globe.ts";
import type { ViewFrame } from "./viewFrameData.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import {
  type PickTick,
  corePick,
  alongRay,
  depthDistance,
  hitOfWord,
  pickResult,
} from "../../scene/pick.ts";
import type { IdRead } from "../../scene/world/slotHold.ts";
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
  /** The camera record the pick used (`PickResult.camera`). */
  cameraRecord: CameraRecord;
  readback: GPUBuffer;
  request: View["pendingPicks"][number];
  /** The read its words are, holding the slots they name until resolved (`World.holdIds`). */
  ids: IdRead;
  /** What a `View.pickPoint` keeps of its tick. */
  tick: PickTick | undefined;
  /** The body anchor's camera, for a `View.pickPosition`. */
  camera: PendingCamera | undefined;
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

interface PendingCamera {
  /** The record the pick used, in the body anchor's coordinates. */
  cameraRecord: CameraRecord;
  position: Float64Array;
  direction: Float64Array;
  up: Float64Array;
  right: Float64Array;
  lens: CameraLens;
  ndcX: number;
  ndcY: number;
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

/** @internal */
export function encodePick(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  view: View,
  frame: ViewFrame,
  request: View["pendingPicks"][number],
  inTick = true,
): void {
  const { device, pipelines } = engine.ctx;
  const { width, height } = frame;
  engine.raster.pickParamsData[0] = Math.min(
    Math.max(Math.floor(request.x), 0),
    width - 1,
  );
  engine.raster.pickParamsData[1] = Math.min(
    Math.max(Math.floor(request.y), 0),
    height - 1,
  );
  device.queue.writeBuffer(
    engine.raster.pickParams,
    0,
    engine.raster.pickParamsData,
  );
  const group = device.createBindGroup({
    layout: pipelines.pick.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: frame.idsView },
      { binding: 1, resource: { buffer: engine.raster.pickParams } },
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
  engine.raster.picks.push({
    view,
    cameraRecord,
    readback,
    request,
    ids: view.world.holdIds(),
    tick:
      request.resolvePoint &&
      pickTick(engine, view, frame, cameraRecord, lens, ndcX, ndcY),
    camera:
      request.resolvePosition &&
      positionCamera(engine, view, frame, ratio, lens, ndcX, ndcY),
    translucent: translucentTerrainPick(engine, view, lens, ndcX, ndcY),
    domain:
      request.resolvePoint || placedGlobes(engine, view).length > 0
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
): PendingCamera {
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

/** @internal */
export function resolvePicks(engine: PickEngine, picks: PendingPick[]): void {
  for (const pick of picks) {
    const { view, readback, request, camera: c, tick } = pick;
    const read = () => {
      const words = new Uint32Array(readback.getMappedRange());
      let featureId = words[0]!;
      let depth = new Float32Array(words.buffer, 4, 1)[0]!;
      readback.unmap();
      // What the pick variant's pass read, if it ran (the content's own
      // point at the hit; terrain drawn across a curvilinear map).
      const sample = pick.domain && readDomain(engine, pick.domain);
      // Translucent terrain nearer than what the opaque pass holds
      // (reverse-Z: nearer is greater) stands in for it.
      const translucent = pick.translucent;
      if (translucent && translucent.depth > depth) {
        featureId = translucent.featureId;
        depth = translucent.depth;
      }
      // Where the terrain is drawn across a curvilinear map, the CPU can't trace it:
      // the variant's pass, which draws it as drawn, stands in.
      if (
        pick.domain &&
        sample &&
        standsInForTerrain(pick.domain, sample, depth)
      ) {
        featureId = sample.feature;
        depth = sample.depth;
      }
      engine.raster.pickReadback.push(readback);
      if (request.resolvePoint) {
        request.resolvePoint(corePick(tick!, featureId, depth, sample));
        return;
      }
      if (request.resolvePosition && c) {
        // The distance along the view axis, through the projection
        // (`depthDistance`), then along the pixel's ray.
        const z = depthDistance(c.lens, depth);
        if (z === undefined) {
          request.resolvePosition(undefined);
          return;
        }
        const p = alongRay(c, c.lens, c.ndcX, c.ndcY, z);
        request.resolvePosition({ position: p, camera: c.cameraRecord });
        return;
      }
      request.resolve!(
        pickResult(
          view.world,
          hitOfWord(view.world, featureId),
          pick.cameraRecord,
        ),
      );
    };
    // Once its words are identity, or a map failed: the slots go back.
    const ended = () => pick.ids.end();
    if (pick.domain) {
      // Both mapped before either is read, as the pass wrote them together.
      const domain = pick.domain.readback;
      let mapped = false;
      whenMapped(
        domain,
        () => {
          mapped = true;
          whenMapped(readback, read, ended);
        },
        () => {
          if (!mapped) {
            ended();
          }
        },
      );
    } else {
      whenMapped(readback, read, ended);
    }
  }
}

/**
 * Serves one pick of a view that doesn't render this tick from its last
 * frame's feature IDs and depth, which still show what is on screen: just
 * the pick pass, no render (hovering picks on every pointer move).
 * @internal
 */
export function serveIdlePick(
  engine: PickEngine,
  rendering: ReadonlySet<View>,
): void {
  const views = engine.views;
  for (let i = 0; i < views.length; i++) {
    const view = views[i]!;
    const frame = engine.raster.viewFrames.get(view);
    if (
      !view.enabled ||
      rendering.has(view) ||
      view.pendingPicks.length === 0 ||
      !frame?.rendered
    ) {
      continue;
    }
    const encoder = engine.ctx.device.createCommandEncoder(PICK_ENCODER);
    encodePick(engine, encoder, view, frame, view.pendingPicks.shift()!, false);
    engine.raster.commandBuffers[0] = encoder.finish();
    engine.ctx.device.queue.submit(engine.raster.commandBuffers);
    resolvePicks(engine, engine.raster.picks);
    engine.raster.picks.length = 0;
    return; // one per tick: the params and result buffers are shared
  }
}
