/**
 * A warning for atmosphere lighting under the surface (CS-1443).
 *
 * Atmosphere lighting reads the sun's light from a table of the body's air,
 * by a point's height above the ellipsoid and the sun's angle to the local
 * up. Below the ground that table holds the ground's own value, and the
 * local up turns with the point's direction from the body's center, so deep
 * inside the body the light is the planet's own shadow: black wherever the
 * sun sits below the local horizon. That is physical, and it is what content
 * placed in raw engineering coordinates, near the body's center instead of
 * on it, shows. The warning names that likely cause, once each time it
 * starts.
 */
import { shownWorld } from "./shownWorld.ts";
import type { EngineErrors } from "../gpu/EngineErrors.ts";
import type { Cartographic } from "../math/ellipsoid.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { View } from "./View.ts";
import { SlotKey } from "./containment.ts";

/**
 * How far below its deepest terrain (`Body.terrainBand.min`) the eye may be
 * before the warning fires, meters. Terrain, tunnels and mines stay inside
 * the band; this keeps the margin the band itself keeps.
 */
export const LIGHTING_DEPTH_MARGIN = 1_000;

/**
 * The depth below the ellipsoid, meters, past which atmosphere lighting
 * warns on `body`: its deepest terrain plus `LIGHTING_DEPTH_MARGIN` (12,000
 * m on the Earth, whose deepest ocean floor is about 10,900 m down).
 */
export function lightingDepthLimit(body: View["body"]): number {
  return -(body.terrainBand?.min ?? 0) + LIGHTING_DEPTH_MARGIN;
}

/**
 * On a view that warned and is still too deep (rule 5: on the view): the
 * warning is not repeated each tick.
 */
const WARNED = new SlotKey<true>("deep lighting warned");
const scratch: Cartographic = { longitude: 0, latitude: 0, height: 0 };

/**
 * Warns, through the engine's errors, when `view`'s eye (`eye`, in the body
 * anchor's axes) is deeper below its body's ellipsoid than
 * `lightingDepthLimit` while the view's sun or environment light comes from
 * the atmosphere. Reports once each time the eye goes that deep, not each
 * tick, and not at all for a body without an atmosphere.
 */
export function reportDeepLighting(
  errors: Pick<EngineErrors, "report">,
  viewId: number | undefined,
  view: View,
  eye: Vec3,
): void {
  const body = view.body;
  const { sunIlluminance, environment } = view.lighting;
  if (
    !body.atmosphere ||
    (sunIlluminance !== "atmosphere" && environment !== "atmosphere") ||
    shownWorld(view).recordCount === 0
  ) {
    view.slots.delete(WARNED);
    return;
  }
  // A camera still at the exact origin was never placed (the default pose,
  // as in the engine's warm-up view): the host hasn't said where it is.
  // Content in raw engineering coordinates puts the eye near the center,
  // not on it.
  if (eye[0] === 0 && eye[1] === 0 && eye[2] === 0) {
    view.slots.delete(WARNED);
    return;
  }
  const limit = lightingDepthLimit(body);
  // A cheap gate before the Newton conversion: the depth below the ellipsoid
  // never exceeds the distance from the surface along the ray from the
  // center, at most the largest radius less the eye's distance. Past the
  // limit (plus 1 m of margin) it cannot warn.
  const radii = body.ellipsoid.radii;
  const reach = Math.max(radii[0]!, radii[1]!, radii[2]!) - limit + 1;
  if (
    reach > 0 &&
    eye[0]! * eye[0]! + eye[1]! * eye[1]! + eye[2]! * eye[2]! > reach * reach
  ) {
    view.slots.delete(WARNED);
    return;
  }
  // Undefined near the body's center: as deep as it gets.
  const height =
    body.ellipsoid.cartesianToCartographic(eye, scratch)?.height ?? -Infinity;
  if (height >= -limit) {
    view.slots.delete(WARNED);
    return;
  }
  if (view.slots.has(WARNED)) {
    return;
  }
  view.slots.set(WARNED, true);
  const depth = Number.isFinite(height)
    ? `${Math.round(-height).toLocaleString("en-US")} m`
    : "at the center,";
  errors.report(
    "frame",
    `The eye of view ${viewId ?? "?"} is ${depth} below the ${body.name} ellipsoid, deeper than ${limit.toLocaleString("en-US")} m (its deepest terrain plus ${LIGHTING_DEPTH_MARGIN.toLocaleString("en-US")} m), and its lighting comes from the atmosphere. There the sun's light is the planet's own shadow, black where the sun is below the local horizon. Likely cause: content placed in raw engineering coordinates, not on the body (place it under a body anchor). A view that should be lit down here sets lighting.sunIlluminance and lighting.environment to a number and "procedural".`,
  );
}
