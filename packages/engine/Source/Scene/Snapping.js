import { Cartesian2, Check, defined } from "@cesium/core";
import { depthToWorld, renderRegion } from "./PickRegion.js";

/**
 * Implementation of {@link Scene#snap}: snap-to-geometry picking.
 *
 * Renders a region with {@link PickRegion} and picks the best hit, preferring
 * edges over surfaces.
 *
 * @namespace Snapping
 *
 * @private
 */
const Snapping = {};

const scratchSnapCoord = new Cartesian2();
const scratchSurfaceCoord = new Cartesian2();

// Radius around the crosshair, in pixels, used to sample the nearest surface
// (the occluder the cursor is on).
const SNAP_OCCLUDER_RADIUS_PIXELS = 3.0;

// An edge more than this fraction deeper than that surface is treated as
// occluded by it (the edge is only visible because it pokes through a gap in a
// nearer silhouette), so snap doesn't punch through to geometry behind the
// object the cursor is on.
const SNAP_OCCLUSION_TOLERANCE = 0.1;

// Width of the region, centered on a winning edge hit, read to find the
// adjacent surface fragment for surfacePosition. Deliberately centered on the
// edge hit rather than the cursor: the cursor-centered snap region can clip
// away the object's surface, potentially causing the server-side backend to
// give a mismatched snap.
const SNAP_SURFACE_REGION_WIDTH = 9.0;

function cursorDist(hit) {
  return Math.sqrt(hit.x * hit.x + hit.y * hit.y);
}

function selectBestHit(hits) {
  // Depth of the nearest surface under the crosshair; edges well behind it are
  // occluded by the object the cursor is on and must not win.
  let occluderDepth = Number.POSITIVE_INFINITY;
  for (const hit of hits) {
    if (!hit.isEdge && cursorDist(hit) <= SNAP_OCCLUDER_RADIUS_PIXELS) {
      occluderDepth = Math.min(occluderDepth, hit.depth);
    }
  }
  const maxEdgeDepth = occluderDepth * (1.0 + SNAP_OCCLUSION_TOLERANCE);

  // Edges outrank surfaces, but only edges in front of (or at) the occluder;
  // otherwise fall back to the closest surface. Within the chosen group the
  // hit closest to the crosshair wins.
  const visible = hits.filter(
    (hit) => !hit.isEdge || hit.depth <= maxEdgeDepth,
  );
  const wantEdge = visible.some((hit) => hit.isEdge);
  const group = visible.filter((hit) => hit.isEdge === wantEdge);
  return group.reduce((best, hit) =>
    cursorDist(hit) < cursorDist(best) ? hit : best,
  );
}

// Find the surface hit belonging to the same object that lies closest to the
// region center, if any. Unlike an edge hit, whose position lies exactly on
// the object's silhouette, this point is unambiguously on the object.
function nearestSurfaceHit(hits, object) {
  let best;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const hit of hits) {
    if (hit.isEdge || hit.object !== object) {
      continue;
    }
    const dist = hit.x * hit.x + hit.y * hit.y;
    if (dist < bestDist) {
      best = hit;
      bestDist = dist;
    }
  }
  return best;
}

function snapHitToWorld(scene, windowPosition, hit) {
  const coords = scratchSnapCoord;
  coords.x = windowPosition.x + hit.x;
  coords.y = windowPosition.y + hit.y;
  return depthToWorld(scene, coords, hit.depth);
}

/**
 * Returns the best snap target in a screen-space region around
 * <code>windowPosition</code>. See {@link Scene#snap} for the public API.
 *
 * @param {Scene} scene
 * @param {Cartesian2} windowPosition Window coordinates at the center of the search region.
 * @param {object} [options] Object with the following properties:
 * @param {number} [options.width=25] Width of the search region in pixels.
 * @param {number} [options.height=options.width] Height of the search region in pixels.
 * @returns {SceneSnapResult | undefined}
 *
 * @private
 */
Snapping.snap = function (scene, windowPosition, options) {
  //>>includeStart('debug', pragmas.debug);
  Check.defined("windowPosition", windowPosition);
  //>>includeEnd('debug');

  const width = options?.width ?? 25;
  const height = options?.height ?? width;

  const hits = renderRegion(
    scene,
    windowPosition,
    width,
    height,
    undefined,
    "Scene.snap",
  );
  if (!defined(hits) || hits.length === 0) {
    return undefined;
  }

  const best = selectBestHit(hits);
  if (!defined(best)) {
    return undefined;
  }

  const position = snapHitToWorld(scene, windowPosition, best);
  if (!defined(position)) {
    return undefined;
  }

  // For edge hits, also unproject the nearest same-object surface fragment so
  // consumers have a seed point that is on the object but off its silhouette.
  // Found with a read centered on the edge hit itself, so the seed does not
  // depend on where in the snap region the cursor was.
  let surfacePosition = position;
  if (best.isEdge) {
    const surfaceOrigin = scratchSurfaceCoord;
    surfaceOrigin.x = windowPosition.x + best.x;
    surfaceOrigin.y = windowPosition.y + best.y;
    const surfaceHits = renderRegion(
      scene,
      surfaceOrigin,
      SNAP_SURFACE_REGION_WIDTH,
      SNAP_SURFACE_REGION_WIDTH,
      undefined,
      "Scene.snap",
    );
    const surfaceHit = nearestSurfaceHit(surfaceHits, best.object);
    surfacePosition = defined(surfaceHit)
      ? snapHitToWorld(scene, surfaceOrigin, surfaceHit)
      : undefined;
  }

  return {
    object: best.object,
    isEdge: best.isEdge,
    position: position,
    surfacePosition: surfacePosition,
    screenPosition: new Cartesian2(
      windowPosition.x + best.x,
      windowPosition.y + best.y,
    ),
  };
};

// Exposed for testing.
Snapping._selectBestHit = selectBestHit;
Snapping._nearestSurfaceHit = nearestSurfaceHit;
Snapping._snapHitToWorld = snapHitToWorld;

export default Snapping;
