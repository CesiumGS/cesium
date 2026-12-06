// The dolly between projections (CS-218): a field-of-view dolly about a
// focus plane, so a perspective view narrows into an orthographic one (or
// widens out of one) with the focus plane's scale held. A navigation
// utility (CS-1123 A): it uses only what core's entry point exports, and
// core's entry point doesn't export it. It moves to `@cesium/navigation`
// with the controllers (CS-1124), which publishes it; until then it is
// tested from this module.
import type { Camera, CameraOrthographic } from "../scene/Camera.ts";

/**
 * @experimental Where a `ProjectionDolly` ends: a field of view (`fov`, as
 * `Camera.fov`: radians across the view's larger dimension), or an
 * orthographic projection by its height (`Camera.setOrthographic`).
 */
export type ProjectionDollyEnd =
  { readonly fov: number } | { readonly orthographic: CameraOrthographic };

/** @experimental How a `ProjectionDolly` moves. */
export interface ProjectionDollyOptions {
  /**
   * The view's aspect (width over height). One that isn't positive and
   * finite (a viewport 0 px tall) is taken as 1.
   */
  readonly aspect: number;
  /**
   * How far the focus plane is in front of the camera's position at the
   * start, along its view (meters): the plane whose scale the dolly holds.
   * The distance to what the view is aimed at, typically; from an
   * orthographic start, the distance to where the perspective end should
   * keep the scale.
   */
  readonly focusDistance: number;
  /**
   * The vertical field of view where the projection switches to or from
   * orthographic (radians; default 0.1°, half of it tan 0.05°). There a
   * point one view height off the focus plane moves under one pixel in a
   * view 1,024 px tall.
   */
  readonly narrowest?: number;
}

/** The default `ProjectionDollyOptions.narrowest`: 0.1°. */
const NARROWEST = (0.1 * Math.PI) / 180;

/**
 * @experimental A dolly between projections on one camera, from its
 * projection when made to `to`, holding the scale of a focus plane
 * `focusDistance` in front of it. `apply(s)` writes the camera at `s` from
 * 0 (the start) to 1 (the end); the caller drives `s` with its own clock
 * and easing, and nothing else here runs on its own.
 *
 * The camera keeps its direction, up and right, and moves only along its
 * view. Between the ends the view is a perspective whose half height on
 * the focus plane runs geometrically from the start's to the end's, as
 * does the tangent of half its vertical field of view, and the camera sits
 * where those two agree: a point on the focus plane stays where it is
 * drawn while the half height is held. An orthographic end has
 * `narrowest`'s tangent, its own height on the focus plane, and the
 * projection switches there: from perspective at the end into an
 * orthographic one; out of an orthographic one first, at the start, into
 * the narrowest perspective. An orthographic end's camera stands where the
 * dolly started. A field-of-view end keeps the start's half height on the
 * focus plane, a dolly zoom. Between two orthographic ends the height runs
 * geometrically, and the planes linearly, with no dolly.
 *
 * A start on a given projection (`Camera.setProjection`), a focus distance
 * or field of view that isn't positive and finite, and a narrowest field
 * of view that isn't between 0 and π are refused, naming them.
 */
export class ProjectionDolly {
  private readonly focus_: Float64Array;
  private readonly camera: Camera;
  private readonly start: Float64Array;
  private readonly from: ProjectionDollyEnd;
  private readonly to: ProjectionDollyEnd;
  private readonly aspect: number;
  private readonly tanFrom: number;
  private readonly tanTo: number;
  private readonly halfFrom: number;
  private readonly halfTo: number;

  constructor(
    camera: Camera,
    to: ProjectionDollyEnd,
    options: ProjectionDollyOptions,
  ) {
    const { focusDistance } = options;
    const narrowest = options.narrowest ?? NARROWEST;
    if (!(focusDistance > 0) || !Number.isFinite(focusDistance)) {
      throw new RangeError(
        `ProjectionDolly: the focus distance must be positive and finite, not ${focusDistance}.`,
      );
    }
    if (!(narrowest > 0 && narrowest < Math.PI)) {
      throw new RangeError(
        `ProjectionDolly: the narrowest field of view must be between 0 and π radians, not ${narrowest}.`,
      );
    }
    if ("fov" in to && !(to.fov > 0 && to.fov < Math.PI)) {
      throw new RangeError(
        `ProjectionDolly: the end's field of view must be between 0 and π radians, not ${to.fov}.`,
      );
    }
    if ("orthographic" in to) {
      // Refused here, by name, rather than at the end of the dolly.
      checkEnd(to.orthographic);
    }
    const aspect =
      options.aspect > 0 && Number.isFinite(options.aspect)
        ? options.aspect
        : 1;
    const ortho = camera.orthographic;
    if (!ortho && camera.givenProjection) {
      throw new RangeError(
        "ProjectionDolly: the camera's projection is a given matrix (setProjection); start from a field of view or an orthographic projection by its height (setOrthographic).",
      );
    }
    this.camera = camera;
    this.aspect = aspect;
    this.start = Float64Array.from(camera.position);
    this.focus_ = Float64Array.from(
      { length: 3 },
      (_, i) => camera.position[i]! + camera.direction[i]! * focusDistance,
    );
    const tanNarrowest = Math.tan(narrowest / 2);
    this.from = ortho ? { orthographic: ortho } : { fov: camera.fov };
    this.to = to;
    this.tanFrom = ortho ? tanNarrowest : Math.tan(camera.fovy(aspect) / 2);
    this.halfFrom = ortho ? ortho.height / 2 : focusDistance * this.tanFrom;
    if ("orthographic" in to) {
      this.tanTo = tanNarrowest;
      this.halfTo = to.orthographic.height / 2;
    } else {
      this.tanTo = Math.tan(fovyOf(to.fov, aspect) / 2);
      this.halfTo = this.halfFrom;
    }
  }

  /**
   * The focus plane's point on the view's axis (meters): a copy, since the
   * dolly's path is fixed when it is made.
   */
  get focus(): Float64Array {
    return Float64Array.from(this.focus_);
  }

  /**
   * The tangent of half the vertical field of view at `s`, geometric from
   * the start's to the end's (an orthographic end's is `narrowest`'s).
   */
  tangentAt(s: number): number {
    return this.tanFrom * Math.pow(this.tanTo / this.tanFrom, clamp(s));
  }

  /** The view's half height on the focus plane at `s` (meters), geometric from the start's to the end's. */
  halfHeightAt(s: number): number {
    return this.halfFrom * Math.pow(this.halfTo / this.halfFrom, clamp(s));
  }

  /** The perspective camera's distance from the focus plane at `s` (meters): `halfHeightAt(s) / tangentAt(s)`. */
  distanceAt(s: number): number {
    return this.halfHeightAt(s) / this.tangentAt(s);
  }

  /**
   * Writes the camera at `s` (clamped to 0 to 1): its position along the
   * view and its projection. Bumps the camera's `version`. A `s` that
   * isn't a number is refused, naming it.
   */
  apply(s: number): this {
    if (Number.isNaN(s)) {
      throw new RangeError("ProjectionDolly.apply: s is NaN.");
    }
    const t = clamp(s);
    const camera = this.camera,
      from = this.from,
      to = this.to;
    const fromOrtho = "orthographic" in from ? from.orthographic : undefined;
    const toOrtho = "orthographic" in to ? to.orthographic : undefined;
    if (fromOrtho && toOrtho) {
      const lerp = (a: number, b: number) => a + (b - a) * t;
      camera.setOrthographic(
        t === 1
          ? toOrtho
          : {
              height: 2 * this.halfHeightAt(t),
              near: lerp(fromOrtho.near, toOrtho.near),
              far: lerp(fromOrtho.far, toOrtho.far),
            },
      );
      camera.position.set(this.start);
      camera.version++;
      return this;
    }
    const end = t === 0 ? fromOrtho : t === 1 ? toOrtho : undefined;
    if (end) {
      camera.setOrthographic(end);
      camera.position.set(this.start);
      camera.version++;
      return this;
    }
    const distance = this.distanceAt(t);
    const tanY = this.tangentAt(t);
    const fov = 2 * Math.atan(this.aspect <= 1 ? tanY : tanY * this.aspect);
    camera.fov = t === 1 && "fov" in to ? to.fov : fov;
    for (let i = 0; i < 3; i++) {
      camera.position[i] = this.focus_[i]! - camera.direction[i]! * distance;
    }
    camera.version++;
    return this;
  }
}

/** Refuses an orthographic end that `Camera.setOrthographic` would, by name. */
function checkEnd({ height, near, far }: CameraOrthographic): void {
  if (!(height > 0) || !Number.isFinite(height)) {
    throw new RangeError(
      `ProjectionDolly: the end's height must be a positive, finite number of meters, not ${height}.`,
    );
  }
  if (!Number.isFinite(near) || !Number.isFinite(far) || !(far > near)) {
    throw new RangeError(
      `ProjectionDolly: the end's near (${near}) and far (${far}) must be finite, with far beyond near.`,
    );
  }
}

/** `Camera.fovy`'s rule: the vertical field of view of `fov` across the larger dimension. */
function fovyOf(fov: number, aspect: number): number {
  return aspect <= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) / aspect);
}

function clamp(s: number): number {
  return Math.min(Math.max(s, 0), 1);
}
