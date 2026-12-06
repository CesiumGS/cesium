// Fitting a camera to bounds (CS-218): it keeps its direction, and moves
// back along it until the bounds are in view; an orthographic camera also
// takes the height and planes that hold them. A navigation utility (CS-1123
// A): it uses only what core's entry point exports, and core's entry point
// doesn't export it. It moves to `@cesium/navigation` with the controllers
// (CS-1124), which publishes it; until then it is tested from this module.
import type { Camera, CameraOrthographic } from "../scene/Camera.ts";

/**
 * @experimental What `fitBounds` fits: a sphere (`center`, `radius`) or an
 * axis-aligned box (`min`, `max`), in meters in the camera's own space (the
 * view's render space). What to fit is the application's. A radius of 0 is
 * fitted as 1 m.
 */
export type FitBounds =
  | { readonly center: ArrayLike<number>; readonly radius: number }
  | { readonly min: ArrayLike<number>; readonly max: ArrayLike<number> };

/** @experimental How `fitBounds` and `fitPose` fit. */
export interface FitOptions {
  /**
   * The view's aspect (width over height). One that isn't positive and
   * finite (a viewport 0 px tall) is taken as 1.
   */
  readonly aspect: number;
  /**
   * How much room to leave, as a factor on the bounds' size on screen
   * (default 1.1: they fill 1 / 1.1 of the view in the tighter direction).
   */
  readonly margin?: number;
}

/**
 * @experimental Where `fitPose` puts the camera: its position (meters), and
 * for an orthographic camera (`Camera.setOrthographic`) the height and
 * planes that hold the bounds. Its direction, up and right are the
 * camera's, unchanged.
 */
export interface FittedPose {
  readonly position: Float64Array;
  readonly orthographic: CameraOrthographic | undefined;
}

/** The default `FitOptions.margin`. */
const MARGIN = 1.1;
/** What a radius of 0 is fitted as, meters. */
const MIN_RADIUS = 1;

/**
 * @experimental The pose that fits `bounds` in the camera's view, without
 * changing the camera (`fitBounds` sets it). The direction, up and right
 * stay; the bounds' center goes on the view direction's axis.
 *
 * - Through the field of view (or a given pinhole's matrix), the camera
 *   moves along its view until the bounds fill 1 / `margin` of the view in
 *   the tighter direction, and stay past the near plane. A sphere then
 *   touches that size; a box's corners are all inside it.
 * - An orthographic camera (`Camera.setOrthographic`) takes the height that
 *   holds the bounds with that margin at the view's aspect, sits in front
 *   of them, and takes near and far planes that hold them along the view:
 *   nothing of the bounds is clipped. The far plane is twice the camera's
 *   distance to the bounds' center, just past their far side, so whatever
 *   lies beyond the bounds along the view is clipped: set the planes again
 *   (`Camera.setOrthographic`) to see past them.
 *
 * Bounds that are empty (a box's `min` past its `max`) or not finite, a
 * negative radius and a margin that isn't positive and finite are refused,
 * naming them. A given projection whose rays don't meet at the camera's
 * position (`Camera.setProjection`) is refused too: its extents are the
 * matrix's, so give an orthographic one by its height instead. So is a
 * given pinhole whose finite far plane would clip the fitted bounds.
 */
export function fitPose(
  camera: Camera,
  bounds: FitBounds,
  options: FitOptions,
): FittedPose {
  const margin = options.margin ?? MARGIN;
  if (!(margin > 0) || !Number.isFinite(margin)) {
    throw new RangeError(
      `fitBounds: the margin must be positive and finite, not ${margin}.`,
    );
  }
  const aspect =
    options.aspect > 0 && Number.isFinite(options.aspect) ? options.aspect : 1;
  const { center, radius, corners } = readBounds(bounds);
  // The corners' offsets from the center along right, up and the view.
  const r = camera.right,
    u = camera.up,
    d = camera.direction;
  const offsets: [number, number, number][] = corners.map((c) => {
    const x = c[0] - center[0]!,
      y = c[1] - center[1]!,
      z = c[2] - center[2]!;
    return [
      x * r[0]! + y * r[1]! + z * r[2]!,
      x * u[0]! + y * u[1]! + z * u[2]!,
      x * d[0]! + y * d[1]! + z * d[2]!,
    ];
  });
  const position = new Float64Array(3);
  const ortho = camera.orthographic;
  if (ortho) {
    // A sphere's extent is its radius along every axis.
    let halfX = radius,
      halfY = radius,
      halfZ = radius;
    for (const [x, y, z] of offsets) {
      halfX = Math.max(halfX, Math.abs(x));
      halfY = Math.max(halfY, Math.abs(y));
      halfZ = Math.max(halfZ, Math.abs(z));
    }
    // Bounds seen end on (a segment along the view) are 1 m across.
    const height = 2 * margin * (Math.max(halfY, halfX / aspect) || MIN_RADIUS);
    // In front of the bounds by the margin's share of their depth (at
    // least 1 m), so the planes hold them with room to spare.
    const room = Math.max(halfZ * margin, halfZ + MIN_RADIUS);
    for (let i = 0; i < 3; i++) {
      position[i] = center[i]! - d[i]! * room;
    }
    return {
      position,
      orthographic: { height, near: 0, far: 2 * room },
    };
  }
  // The view's half-widths as slopes per meter forward, the tighter side of
  // each axis about the principal point, shrunk by the margin. Through
  // `intrinsics`, which refuses a given matrix whose rays don't meet.
  const k = givenPinhole(camera, aspect);
  const sx = (Math.min(1 + k.shiftX, 1 - k.shiftX) * k.tanX) / margin,
    sy = (Math.min(1 + k.shiftY, 1 - k.shiftY) * k.tanY) / margin;
  if (!(sx > 0) || !(sy > 0)) {
    throw new RangeError(
      "fitBounds: the principal point is at or past the view's edge, so nothing centered fits.",
    );
  }
  let distance = 0;
  // How far past the center along the view the bounds reach.
  let depth = radius;
  if (corners.length === 0) {
    // A sphere: tangent to the narrower of the view's two wedges.
    const sin = Math.min(sx / Math.hypot(1, sx), sy / Math.hypot(1, sy));
    distance = Math.max(radius / sin, camera.near + radius);
  } else {
    for (const [x, y, z] of offsets) {
      distance = Math.max(
        distance,
        Math.abs(x) / sx - z,
        Math.abs(y) / sy - z,
        camera.near - z,
      );
      depth = Math.max(depth, z);
    }
  }
  // A given pinhole's far plane may be finite (`projectionFromIntrinsics`).
  if (distance + depth > camera.far) {
    throw new RangeError(
      `fitBounds: the fitted bounds reach ${distance + depth} m along the view, past the given projection's far plane (${camera.far} m): give it a farther one.`,
    );
  }
  for (let i = 0; i < 3; i++) {
    position[i] = center[i]! - d[i]! * distance;
  }
  return { position, orthographic: undefined };
}

/**
 * @experimental Fits `bounds` in the camera's view (`fitPose`, which says
 * how and what it refuses): sets the camera's position, and an orthographic
 * camera's height and planes. Bumps `version`.
 */
export function fitBounds(
  camera: Camera,
  bounds: FitBounds,
  options: FitOptions,
): Camera {
  const pose = fitPose(camera, bounds, options);
  if (pose.orthographic) {
    camera.setOrthographic(pose.orthographic);
  }
  camera.position.set(pose.position);
  camera.version++;
  return camera;
}

/**
 * A sphere's center and radius (at least 1 m) with no corners, or a box's
 * center and 8 corners (radius 0). A box of no size is the 1 m sphere.
 */
function readBounds(bounds: FitBounds): {
  center: Float64Array;
  radius: number;
  corners: [number, number, number][];
} {
  const point = (name: string, p: ArrayLike<number>): Float64Array => {
    const out = Float64Array.from({ length: 3 }, (_, i) => p[i] as number);
    if (p.length < 3 || !out.every(Number.isFinite)) {
      throw new RangeError(
        `fitBounds: the bounds' ${name} must be three finite numbers.`,
      );
    }
    return out;
  };
  if ("radius" in bounds) {
    const center = point("center", bounds.center);
    const radius = bounds.radius;
    if (!(radius >= 0) || !Number.isFinite(radius)) {
      throw new RangeError(
        `fitBounds: the bounds' radius must be finite and not negative, not ${radius}.`,
      );
    }
    return { center, radius: radius || MIN_RADIUS, corners: [] };
  }
  const min = point("min", bounds.min),
    max = point("max", bounds.max);
  for (let i = 0; i < 3; i++) {
    if (min[i]! > max[i]!) {
      throw new RangeError(
        `fitBounds: the bounds are empty: min (${Array.from(min).join(", ")}) is past max (${Array.from(max).join(", ")}).`,
      );
    }
  }
  const center = Float64Array.from({ length: 3 }, (_, i) => {
    return (min[i]! + max[i]!) / 2;
  });
  if (min.every((m, i) => m === max[i])) {
    return { center, radius: MIN_RADIUS, corners: [] };
  }
  const corners: [number, number, number][] = [];
  for (let c = 0; c < 8; c++) {
    corners.push([
      c & 1 ? max[0]! : min[0]!,
      c & 2 ? max[1]! : min[1]!,
      c & 4 ? max[2]! : min[2]!,
    ]);
  }
  return { center, radius: 0, corners };
}

/** The camera's pinhole at `aspect`: slopes per meter forward and the principal point's offset in NDC. */
function givenPinhole(
  camera: Camera,
  aspect: number,
): { tanX: number; tanY: number; shiftX: number; shiftY: number } {
  let k;
  try {
    k = camera.intrinsics(aspect, 1);
  } catch (error) {
    // `intrinsics` refuses, with a RangeError, only a projection whose rays
    // don't meet at the camera's position; anything else isn't that.
    if (!(error instanceof RangeError)) {
      throw error;
    }
    throw new RangeError(
      "fitBounds: the camera's given projection (setProjection) has rays that don't meet at its position, so its extents are the matrix's: give it an orthographic one by its height (setOrthographic) to fit.",
      { cause: error },
    );
  }
  return {
    tanX: aspect / (2 * k.fx),
    tanY: 1 / (2 * k.fy),
    shiftX: (2 * k.cx) / aspect - 1,
    shiftY: 1 - 2 * k.cy,
  };
}
