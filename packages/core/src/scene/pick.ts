// Core picks (spec section 7.9; plan 5a, Task 15): what is drawn under a
// pixel, as the core knows it: a position in render space (the rig's
// position reference frame) with the anchor it was drawn under, the view,
// the draw and the feature, all from the tick whose image the pick read. A
// pick interpreter turns that into what an application asks for: the frames
// module's tags it with its reference frame (`createFramesPickInterpreter`),
// the engineering module's with design coordinates (`pickDesign`).
import type { FrameKey } from "../camera/frameResolver.ts";
import type { Route } from "../camera/route.ts";
import type { GeometryAccuracy } from "../geometry/query.ts";
import type { Body } from "./Body.ts";
import { UNDERLAY_DEPTH } from "../render/layout.ts";
import type { CameraPose, CameraRecord } from "./Camera.ts";
import {
  type CameraLens,
  type CameraProjection,
  lensDistance,
  lensHalfHeight,
} from "./projection.ts";
import type { PickResult, View } from "./View.ts";
import { inverseRotate } from "./viewAnchors.ts";
import {
  type DomainSample,
  type PickDomain,
  resolveDomain,
  sampleHit,
} from "./pickDomain.ts";
import type { SceneItem } from "./SceneItem.ts";
import type { World } from "./World.ts";
import type { AnchorHandle, DrawHandle, HitIdentity } from "./world/types.ts";

/**
 * The camera a pick's position and feature were read with, for projecting
 * into that same tick (`projectToPixel`); public as `SnapCamera`. In a core
 * pick, in the hit anchor's coordinates (as `CorePick.anchorPosition`).
 */
export interface PickCamera extends CameraPose {
  readonly position: Float64Array;
  readonly direction: Float64Array;
  readonly up: Float64Array;
  readonly right: Float64Array;
  /**
   * @experimental The projection the view drew with, for its size
   * (`CameraProjection`: a general projective matrix with its near and far
   * planes; nothing nearer than `near` is drawn). Project with it.
   */
  readonly projection: CameraProjection;
  /** The view's size in CSS pixels. */
  readonly width: number;
  readonly height: number;
}

/** A point a pick reports, with the reference frame it is in (`CorePick.truePosition`). */
export interface PickPoint {
  /** Meters, float64. */
  readonly position: Float64Array;
  /** The frame it is in: the hit anchor's (`CorePick.anchor`), or the render root's (`CorePick.root`). */
  readonly frame: FrameKey;
}

/**
 * What is drawn under a pixel (`View.pickPoint`), all from the tick whose
 * image the pick read: its position, the anchors' placements, the camera and
 * the scene time, never mixed with a later tick's (plan 5a, Review Focus 3).
 * `position` is in render space; `anchorPosition` and `pose` are in the
 * hit anchor's coordinates. `draw` and `feature` are looked up in the world
 * when the readback maps, from the feature ID the pick pass read.
 */
export interface CorePick {
  readonly view: View;
  /**
   * Render space: the view's render root (`root`) at that tick, m. Read from
   * the depth buffer: the depth at the pixel's center, fitted from the
   * samples that hold the hit feature (`pixelCenterDepth`), placed on the
   * ray through the center.
   * - Three or four of the pixel's four samples on one triangle of the
   *   feature: the drawn surface's point on that ray, to within the fit's
   *   precision from float32 depths: 4 × 2⁻²⁴ of the distance under a
   *   perspective (12 µm at 50 m), of the far plane's distance less the
   *   point's under an orthographic. That bounds the reconstruction from what
   *   the depth buffer holds, not the point's accuracy against the content,
   *   and leaves out the GPU's own float32 rounding of the drawn geometry,
   *   which no CPU test measures. Where that rounding puts four samples off
   *   one plane (possible on a triangle spanning much of the view), the pick
   *   falls back to sample 0's depth: the next case's bound.
   * - The feature's edge (one or two of its samples), a crease inside the
   *   pixel (several triangles of one feature), or a surface turned past
   *   about 83° from the view (a perspective with the default field of
   *   view, at 1080 rows; 80° at 720, and 70° at about 360, as the limit
   *   shrinks with the view's size): off by up to the surface's change in
   *   distance over 0.4 px.
   * - A depth step inside one feature (a ridge over a valley in one terrain
   *   tile, a wall over a street): at the depth of the surface sample 0
   *   saw, nearer or farther, on the center's ray. That is off the surface
   *   by its change in distance over 0.4 px, or by the whole step where the
   *   center's ray meets the other surface. A step the samples can't tell
   *   from a steep surface (a straight edge splitting them two and two, or
   *   one across two or three of them) may leave the point between the two
   *   surfaces, at most 2⁻⁹ of sample 0's distance from it along the view,
   *   under a perspective or an orthographic projection: about 2⁻⁹ of the
   *   distance (0.1 m at 50 m) off the surface sample 0 saw.
   *
   * For snapping and measurement, use `truePosition` where it is set; this
   * is the point where it isn't.
   */
  readonly position: Float64Array;
  /** The view's render root at that tick: the rig's position reference frame. */
  readonly root: FrameKey;
  /**
   * The anchor the hit draw hangs under (undefined: the transform table's
   * root). With depth but no draw (the bare ellipsoid), the view's body
   * anchor.
   */
  readonly anchor: AnchorHandle | undefined;
  /**
   * The body the hit belongs to: its anchor's (`AnchorHandle.body`), undefined
   * under an anchor with no body or under none (plan 5c's call 7).
   */
  readonly body?: Body;
  /**
   * `position` carried to `anchor`'s axes by the anchor's rigid placement
   * (Earth-fixed under the Earth's anchor), m: where the content is DRAWN,
   * written in the anchor's coordinates. Where the anchor is drawn across a
   * curvilinear map (a vertical exaggeration, a reprojection) the curvilinear map is not undone
   * here, so this is not where the content is: take `truePosition` (the
   * content's own point, when `domain` is set) or `truePick(pick).position`
   * (which also inverts the route where there is no domain point) for the
   * point in the anchor's true coordinates. With no curvilinear map the two agree.
   * Its accuracy is `position`'s.
   */
  readonly anchorPosition: Float64Array;
  /**
   * The route that drew the hit anchor's content at that tick, when it
   * crosses a curvilinear map, with each curvilinear map's `scale` frozen at its value then: a pick
   * resolves a few frames after the call, and a slider may have moved since,
   * so this (not `view.anchorRoute`) is what inverts the drawn `position`
   * as it was drawn. Its `revision` is the route's revision then. Absent for
   * an anchor drawn rigidly.
   */
  readonly route?: Route;
  /**
   * The hit draw, if a draw was hit and is still in the world when the
   * readback maps (looked up then, from the feature ID read).
   */
  readonly draw: DrawHandle | undefined;
  /** The hit feature, looked up when the readback maps, as `View.pick`. */
  readonly feature: PickResult | undefined;
  /** The item that drew the hit, if an item did (`World.itemOfDraw`). */
  readonly item?: SceneItem;
  /** The scene clock's seconds at that tick (0 without a clock). */
  readonly seconds: number;
  /** The pick camera's pose at that tick, in `anchor`'s coordinates. */
  readonly pose: PickCamera;
  /**
   * The camera record the pick used: that tick's camera in the render root
   * (`root`) at `seconds`, for an image the view's size in CSS pixels (as
   * the pick's x and y).
   */
  readonly camera: CameraRecord;
  /**
   * Where the hit is in the content's own domain, when the pick variant
   * resolved it (a mesh's triangle and the barycentrics, or a b-rep face and
   * its (u, v)); then `truePosition`, `drawnPosition` and `accuracy` are
   * set too. Undefined for content without a domain to evaluate (the bare
   * ellipsoid, billboards, points, a face with no b-rep) and where the
   * variant's hit isn't the one the image holds: the depth's `position`
   * is all there is.
   */
  readonly domain?: PickDomain;
  /**
   * The content's own point there, in `anchorPosition`'s coordinates
   * (`frame` names them): the stored triangle's or the exact face's, carried
   * by the draw's matrix. A placement that bends the draw (a curvilinear map), or a
   * custom shader's vertex stage that moves it, changed where it is drawn,
   * not where it is: this is where the content is, never inverted from the
   * drawn position. Evaluated on the content at the domain point the pick
   * variant found, not read from a depth: how well it is known is
   * `accuracy`. Use it for snapping and measurement when it is set.
   */
  readonly truePosition?: PickPoint;
  /** Where it is drawn: `position`, in render space (the frame is `root`). */
  readonly drawnPosition?: PickPoint;
  /** How well `truePosition` is known: exact for a b-rep face (`refinePick`); on the triangle for a mesh. */
  readonly accuracy?: GeometryAccuracy;
}

/** Turns a core pick into what an application asks for, or undefined when it can't. */
export interface PickInterpreter<T> {
  interpret(pick: CorePick): T | undefined;
}

/**
 * @internal What the engine keeps of the tick a pick reads, taken as its
 * pick pass is encoded: the view's camera in render space, its anchors'
 * placements, its render root and the scene time.
 */
export interface PickTick {
  readonly view: View;
  readonly world: World;
  readonly root: FrameKey;
  readonly seconds: number;
  readonly bodyAnchor: AnchorHandle | undefined;
  /**
   * Render space ← anchor, for the table root (`undefined`) and each anchor
   * of the world then; `undefined` at the identity.
   */
  readonly placements: ReadonlyMap<
    AnchorHandle | undefined,
    Float64Array | undefined
  > & {
    /**
     * The routes of the anchors drawn across a curvilinear map at that tick, by anchor
     * slot (0: the table's root), scales frozen (`View.pickPlacements`).
     */
    readonly routes?: ReadonlyArray<Route | undefined>;
  };
  /** The view's camera, in render space. */
  readonly camera: CameraPose;
  /** The camera record the pick used (`CorePick.camera`). */
  readonly cameraRecord: CameraRecord;
  /** What the view saw through at that tick, from its projection (`Camera.lens`). */
  readonly lens: CameraLens;
  /** The view's size in CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** The pixel's center in normalized device coordinates (y up). */
  readonly ndcX: number;
  readonly ndcY: number;
}

/**
 * @internal A feature's pick result (`View.pick`): what the hit names (its
 * stable ID, key and labels, `World.identityAt`) and its properties, with
 * the camera record and the scene time the pick's image was made with.
 */
export function pickResult(
  world: Pick<World, "draws" | "hasDraw">,
  hit: HitIdentity | undefined,
  camera: CameraRecord,
): PickResult | undefined {
  if (!hit) {
    return undefined;
  }
  const points = world.hasDraw(hit.draw)
    ? world.draws.drawBatches[hit.draw.index]?.points === true
    : false;
  return {
    id: hit.id,
    key: hit.key,
    scope: hit.scope,
    labels: hit.labels,
    name: hit.name,
    ...(hit.properties ? { properties: hit.properties } : {}),
    ...(hit.item ? { item: hit.item } : {}),
    draw: hit.draw,
    basis: points ? "point" : "surface",
    // A point without a feature of its own: the content names it, and the
    // point is a sample of it.
    ...(points &&
      hit.key.kind === "draw" && {
        sample: { index: hit.local },
      }),
    camera,
    time: { seconds: camera.pose.seconds },
  };
}

/**
 * @internal What a word the pick pass wrote names, as one hit
 * (`World.slotOfWord`, then `World.identityAt`): undefined for 0 or a word
 * no draw's range holds.
 */
export function hitOfWord(
  world: Pick<World, "slotOfWord" | "identityAt">,
  word: number,
): HitIdentity | undefined {
  const at = world.slotOfWord(word);
  return at && world.identityAt(at.slot, at.feature);
}

/**
 * The distance along the view axis of a reversed depth, through the lens's
 * projection (`lensDistance`: near / depth for a perspective with an
 * infinite far plane), or undefined over the sky (depth 0). Underlay draws
 * (the bare ellipsoid) scale their depth down.
 */
export function depthDistance(
  lens: CameraLens,
  depth: number,
): number | undefined {
  if (!(depth > 0)) {
    return undefined;
  }
  return lensDistance(
    lens,
    depth <= UNDERLAY_DEPTH ? depth / UNDERLAY_DEPTH : depth,
  );
}

/**
 * The point at distance `z` along the view axis on the ray through a pixel
 * (NDC `ndcX`, `ndcY`, y up), seen from `pose` through `lens` (as the pick
 * pass's position is computed for every pick): the ray starts where the
 * projection says (at the camera's position through one eye point) and runs
 * along its direction.
 */
export function alongRay(
  pose: CameraPose,
  lens: CameraLens,
  ndcX: number,
  ndcY: number,
  z: number,
): Float64Array {
  const p = new Float64Array(3);
  const x = (ndcX - lens.shiftX) * lens.tanX,
    y = (ndcY - lens.shiftY) * lens.tanY;
  const ox = ndcX * lens.spanX + lens.offsetX,
    oy = ndcY * lens.spanY + lens.offsetY;
  for (let i = 0; i < 3; i++) {
    p[i] =
      pose.position[i]! +
      (ox * pose.right[i]! + oy * pose.up[i]!) +
      z * (pose.direction[i]! + x * pose.right[i]! + y * pose.up[i]!);
  }
  return p;
}

/**
 * @internal The core pick a pick pass read at `tick`: undefined over the
 * sky. The anchor position is computed from the camera re-expressed in the
 * anchor (as `View.anchorCamera`), so under the body anchor it equals what
 * `View.pickPosition` gives, bit for bit.
 */
export function corePick(
  tick: PickTick,
  featureId: number,
  depth: number,
  sample?: DomainSample,
): CorePick | undefined {
  const z = depthDistance(tick.lens, depth);
  if (z === undefined) {
    return undefined;
  }
  const { lens } = tick;
  const position = alongRay(tick.camera, lens, tick.ndcX, tick.ndcY, z);
  const info = hitOfWord(tick.world, featureId);
  const draw = info?.draw;
  // A draw removed since the pass (held for it) is placed nowhere now.
  let anchor =
    info?.live === true ? tick.world.drawAnchor(info.draw) : tick.bodyAnchor;
  if (!tick.placements.has(anchor)) {
    // Not an anchor at that tick (made since): nothing was drawn under it.
    anchor = tick.bodyAnchor;
  }
  const m = tick.placements.get(anchor);
  const c = tick.camera;
  const pose: PickCamera = {
    position: new Float64Array(3),
    direction: new Float64Array(3),
    up: new Float64Array(3),
    right: new Float64Array(3),
    projection: tick.cameraRecord.projection,
    width: tick.width,
    height: tick.height,
  };
  inverseRotate(m, c.position, pose.position, true);
  inverseRotate(m, c.direction, pose.direction, false);
  inverseRotate(m, c.up, pose.up, false);
  inverseRotate(m, c.right, pose.right, false);
  // The variant's hit counts where it is the image's: the same draw and feature.
  const resolved =
    sample && info && sampleHit(sample) && sample.feature === featureId
      ? resolveDomain(
          sample,
          tick.world,
          info.draw,
          info.local,
          // A pixel's size at the hit, m (a CSS pixel's; the device's is no larger).
          (2 * lensHalfHeight(lens, z)) / tick.height,
        )
      : undefined;
  const route = tick.placements.routes?.[anchor?.slot ?? 0];
  return {
    view: tick.view,
    position,
    root: tick.root,
    anchor,
    ...(anchor?.body !== undefined && { body: anchor.body }),
    anchorPosition: alongRay(pose, lens, tick.ndcX, tick.ndcY, z),
    ...(route && { route }),
    draw,
    feature: pickResult(tick.world, info, tick.cameraRecord),
    ...(info?.item && { item: info.item }),
    seconds: tick.seconds,
    pose,
    camera: tick.cameraRecord,
    ...(resolved && {
      domain: resolved.domain,
      truePosition: { position: resolved.position, frame: anchor ?? tick.root },
      drawnPosition: { position, frame: tick.root },
      accuracy: resolved.accuracy,
    }),
  };
}
