import * as v3 from "../math/vec3.ts";
import * as m4 from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Mat4 } from "../math/mat4.ts";
import { Ellipsoid } from "../math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../math/transforms.ts";
import type { FrameKey } from "../camera/frameResolver.ts";
import {
  type CameraLens,
  type CameraProjection,
  checkOrthographic,
  lensOf,
  lensPlanes,
  lensStart,
  newLens,
  projectionFromMatrix,
  projectionWithPlanes,
  usableAspect,
  writeOrthographic,
} from "./projection.ts";

/**
 * A camera in the Earth-fixed frame (float64). Rendering is camera-relative:
 * the view matrix is rotation-only, and draws are translated by (origin -
 * position) on the GPU.
 *
 * Its projection is a general projective matrix (`projection`,
 * `CameraProjection`), and everything the engine draws, culls, picks and
 * selects with is derived from that matrix. By default the matrix follows a
 * field of view that fits any view's aspect: `fov` follows 1.x
 * `PerspectiveFrustum` semantics (the field of view of the larger viewport
 * dimension), and `setIntrinsics` sets it from a pinhole's intrinsics, with
 * an off-center principal point and pixels that need not be square.
 * `setOrthographic` gives an orthographic projection of a height that
 * fits any view's aspect, as the field of view does. `setProjection` gives
 * a matrix instead (an orthographic, an off-axis or any other one), used as
 * given. `record` reports the camera as a `CameraRecord`.
 */
export class Camera {
  /**
   * Where it is (Earth-fixed meters). Written in place, it needs
   * `version++` (as `direction` and `up` do): that is how views, links and
   * the engine's sleeping loop see the change.
   */
  readonly position = v3.vec3();
  readonly direction = v3.vec3(0, 0, -1);
  readonly up = v3.vec3(0, 1, 0);
  readonly right = v3.vec3(1, 0, 0);
  private fov_ = Math.PI / 3;
  private near_ = DEFAULT_NEAR;
  private version_ = 0;
  // The lens beyond `fov` (`setIntrinsics`): the principal point in
  // normalized device coordinates (0, 0 at the view's center, y up), and
  // fy / fx (1 for square pixels). At their defaults the projection is
  // exactly the symmetric one of `fov`.
  private shiftX_ = 0;
  private shiftY_ = 0;
  private pixelAspect_ = 1;
  // A projection given as a matrix (`setProjection`), used as given at any
  // aspect: undefined while the field of view sets it.
  private given_: CameraProjection | undefined = undefined;
  // An orthographic projection by its height (`setOrthographic`), made for
  // each view's aspect: undefined while the field of view or a given
  // matrix sets it.
  private ortho_: CameraOrthographic | undefined = undefined;

  /**
   * The field of view of the larger viewport dimension (radians). Setting
   * it goes back to the field of view's projection (from a given one,
   * `setProjection`), and bumps `version`.
   */
  get fov(): number {
    return this.fov_;
  }
  set fov(fov: number) {
    this.fov_ = fov;
    this.given_ = undefined;
    this.ortho_ = undefined;
    this.version++;
  }

  /**
   * The near plane's distance along the view direction (meters). Setting
   * it bumps `version`; on a given projection (`setProjection`) it writes
   * the matrix's depth rows again, keeping its far plane, and on an
   * orthographic one (`setOrthographic`) it sets that one's near plane,
   * keeping the field of view's for when it comes back.
   *
   * So code that sets `near` for a perspective view moves an orthographic
   * view's near plane too: the Viewer's `zoomTo` writes 0.001 m to 0.1 m,
   * which puts it just in front of the camera's position. An orthographic
   * near plane that should stay elsewhere (behind the camera, to draw what
   * the camera stands in) is set again after it, with `setOrthographic`.
   */
  get near(): number {
    return this.given_
      ? this.given_.near
      : this.ortho_
        ? this.ortho_.near
        : this.near_;
  }
  set near(near: number) {
    const ortho = this.ortho_;
    if (ortho) {
      checkOrthographic("near", ortho.height, near, ortho.far);
      this.ortho_ = Object.freeze({
        height: ortho.height,
        near,
        far: ortho.far,
      });
      this.version++;
      return;
    }
    if (this.given_) {
      this.given_ = projectionWithPlanes(this.given_, near, this.given_.far);
    }
    this.near_ = near;
    this.version++;
  }

  /**
   * @experimental The far plane's distance along the view direction
   * (meters): `Infinity` for the field of view's projection, the given
   * or orthographic one's otherwise (`setProjection`, `setOrthographic`).
   */
  get far(): number {
    return this.given_
      ? this.given_.far
      : this.ortho_
        ? this.ortho_.far
        : Infinity;
  }

  /**
   * @experimental The orthographic projection `setOrthographic` set (its
   * height and planes), or undefined while the field of view or a given
   * matrix sets the projection.
   */
  get orthographic(): CameraOrthographic | undefined {
    return this.ortho_;
  }

  /**
   * @experimental Projects orthographically: `height` meters tall in the
   * view's plane, centered on the view direction, and as wide as each
   * view's aspect makes it (`projectionFromOrthographicHeight`), so one
   * camera fits any view, as the field of view does. `near` and `far` are
   * finite, along the view direction from the camera's position (meters);
   * near may be behind it. A height that isn't positive and finite, and
   * planes that aren't finite with far beyond near, are refused by name.
   * Undefined goes back to the field of view's projection from an
   * orthographic or a given one (`setProjection`), with the field of view's
   * near plane: the one it had, or 0.1 m where that one isn't positive (a
   * given projection's near plane, which `setProjection` makes the
   * camera's, may be at or behind its position). Setting `fov`,
   * `setIntrinsics` or `setProjection` replaces it. Bumps `version`.
   */
  setOrthographic(orthographic: CameraOrthographic | undefined): this {
    if (orthographic) {
      const { height, near, far } = orthographic;
      checkOrthographic("setOrthographic", height, near, far);
      this.ortho_ = Object.freeze({ height, near, far });
      this.given_ = undefined;
    } else {
      this.toFieldOfView();
    }
    this.version++;
    return this;
  }

  /**
   * Goes back to the field of view's projection, with a near plane it can
   * use: a perspective's is in front of the camera.
   */
  private toFieldOfView(): void {
    this.ortho_ = undefined;
    this.given_ = undefined;
    if (!(this.near_ > 0) || !Number.isFinite(this.near_)) {
      this.near_ = DEFAULT_NEAR;
    }
  }

  /**
   * @experimental The projection given as a matrix (`setProjection`), or
   * undefined while the field of view sets it.
   */
  get givenProjection(): CameraProjection | undefined {
    // A copy: the camera's own changes only through `setProjection` and
    // `near`, which bump `version`.
    const given = this.given_;
    return (
      given && {
        matrix: Float64Array.from(given.matrix),
        near: given.near,
        far: given.far,
      }
    );
  }

  /**
   * @experimental Projects through `projection` (`CameraProjection`: from
   * `projectionFromIntrinsics`, `projectionFromOrthographic`,
   * `projectionFromFrustum` or `projectionFromMatrix`), used as given at
   * any view's aspect: a host that gives one sizes it to its view. The
   * matrix is checked as `projectionFromMatrix` checks one, and its near and
   * far planes must be the matrix's; the camera keeps a copy. Its near plane
   * becomes the camera's. Undefined goes back to the field of view's
   * projection, as `setOrthographic(undefined)` does: with the near plane
   * the given one had, or 0.1 m where that one isn't positive. Bumps
   * `version`.
   */
  setProjection(projection: CameraProjection | undefined): this {
    if (projection) {
      const read = projectionFromMatrix(projection.matrix);
      const agrees = (given: number, own: number) =>
        given === own ||
        Math.abs(given - own) <= 1e-9 * Math.max(1, Math.abs(own));
      if (
        !agrees(projection.near, read.near) ||
        !agrees(projection.far, read.far)
      ) {
        throw new RangeError(
          `setProjection: near ${projection.near} and far ${projection.far} aren't the matrix's (${read.near} and ${read.far}).`,
        );
      }
      this.given_ = {
        matrix: read.matrix,
        near: projection.near,
        far: projection.far,
      };
      this.ortho_ = undefined;
      this.near_ = projection.near;
    } else {
      this.toFieldOfView();
    }
    this.version++;
    return this;
  }
  private readonly watchers: Array<() => void> = [];

  /**
   * Incremented on every change so views and links can detect motion
   * cheaply. Each increment (also `camera.version++` after writing the
   * vectors in place) calls the watchers: the engine's frame loop, which
   * sleeps on demand when nothing changes, wakes for it.
   */
  get version(): number {
    return this.version_;
  }
  set version(version: number) {
    this.version_ = version;
    const watchers = this.watchers;
    for (let i = 0; i < watchers.length; i++) {
      watchers[i]!();
    }
  }

  /** Calls `watcher` on each change (`version`); returns the remover. */
  watch(watcher: () => void): () => void {
    this.watchers.push(watcher);
    return () => {
      const i = this.watchers.indexOf(watcher);
      if (i >= 0) {
        this.watchers.splice(i, 1);
      }
    };
  }

  copyFrom(other: Camera): this {
    v3.copy(this.position, other.position);
    v3.copy(this.direction, other.direction);
    v3.copy(this.up, other.up);
    v3.copy(this.right, other.right);
    return this.copyLens(other);
  }

  /**
   * @internal Copies `other`'s lens (field of view, near plane, principal
   * point and pixel aspect, and a given or orthographic projection), not
   * its pose.
   */
  copyLens(other: Camera): this {
    this.fov_ = other.fov_;
    this.near_ = other.near_;
    this.shiftX_ = other.shiftX_;
    this.shiftY_ = other.shiftY_;
    this.pixelAspect_ = other.pixelAspect_;
    // Not shared: each camera its own matrix.
    this.given_ = other.given_ && {
      ...other.given_,
      matrix: Float64Array.from(other.given_.matrix),
    };
    // Immutable: shared as is.
    this.ortho_ = other.ortho_;
    this.version++;
    return this;
  }

  /**
   * Sets the lens from a pinhole's intrinsics (`CameraIntrinsics`): `fov`
   * from `fy`, and the principal point and pixel aspect, which `fov` alone
   * can't give. The view needn't be `width` × `height`: at another size the
   * intrinsics scale with it (as an image resized), and at another aspect
   * the field of view follows `fov`'s rule. Undefined goes back to a
   * centered principal point and square pixels, keeping `fov`. Setting
   * `fov` later keeps the principal point and the pixel aspect. Either
   * goes back to the field of view's projection from a given or
   * orthographic one (`setProjection`, `setOrthographic`).
   *
   * Everything that reads the lens follows an off-center principal point:
   * the projection, the culling planes, `rayDirection`, `View.toPixel`,
   * picks and snaps, and the renderer's own readers (the sky and the
   * aerial perspective, occlusion culling, light culling, the shadow
   * cascades, ambient occlusion, the star cells and glare).
   *
   * `distortion` is a model's name and coefficients (`CameraDistortion`).
   * Only `"none"` is built: the others are refused by name, so they can come
   * later, as a post stage, without a change here. Rolling shutter is out of
   * scope: a record is one pose for the whole image.
   */
  setIntrinsics(
    intrinsics: CameraIntrinsics | undefined,
    distortion?: CameraDistortion,
  ): this {
    if (distortion !== undefined) {
      checkDistortion(distortion);
    }
    this.given_ = undefined;
    this.ortho_ = undefined;
    if (intrinsics === undefined) {
      this.shiftX_ = 0;
      this.shiftY_ = 0;
      this.pixelAspect_ = 1;
      this.version++;
      return this;
    }
    const { width, height, fx, fy, cx, cy } = intrinsics;
    for (const [name, value] of [
      ["width", width],
      ["height", height],
      ["fx", fx],
      ["fy", fy],
    ] as const) {
      if (!(value > 0) || !Number.isFinite(value)) {
        throw new RangeError(
          `setIntrinsics: ${name} must be a positive, finite number of pixels, not ${value}.`,
        );
      }
    }
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
      throw new RangeError(
        `setIntrinsics: the principal point (${cx}, ${cy}) must be finite.`,
      );
    }
    const aspect = width / height;
    // The tangent of the half field of view, up, and the larger dimension's.
    const tanY = height / (2 * fy);
    this.fov_ = 2 * Math.atan(aspect <= 1 ? tanY : tanY * aspect);
    this.shiftX_ = (2 * cx) / width - 1;
    this.shiftY_ = 1 - (2 * cy) / height;
    this.pixelAspect_ = fy / fx;
    this.version++;
    return this;
  }

  /**
   * The camera's intrinsics for a view of `width` × `height` pixels: from
   * `fov`, with the principal point and pixel aspect `setIntrinsics` set
   * (by default centered, and square). Pixels are counted from the view's
   * top-left corner, y down, so a centered principal point is at
   * (width / 2, height / 2).
   */
  intrinsics(width: number, height: number): CameraIntrinsics {
    if (this.ortho_) {
      throw new RangeError(
        "intrinsics: an orthographic projection's rays are parallel, so it has no pinhole intrinsics.",
      );
    }
    const given = this.given_;
    if (given) {
      // A given matrix's own pinhole, where its rays meet at the eye.
      const m = given.matrix;
      const wz = -m[11]!;
      if (m[15] !== 0 || m[12] !== 0 || m[13] !== 0 || !(wz > 0)) {
        throw new RangeError(
          "intrinsics: the given projection's rays don't meet at the camera's position, so it has no pinhole intrinsics.",
        );
      }
      return {
        width,
        height,
        fx: ((m[0]! / wz) * width) / 2,
        fy: ((m[5]! / wz) * height) / 2,
        cx: ((1 - m[8]! / wz) * width) / 2,
        cy: ((m[9]! / wz + 1) * height) / 2,
      };
    }
    const tanY = Math.tan(this.fovy(width / height) / 2);
    // fy / fx is the pixel aspect: with square pixels fx is fy exactly.
    const fy = height / (2 * tanY);
    return {
      width,
      height,
      fx: fy / this.pixelAspect_,
      fy,
      cx: ((this.shiftX_ + 1) / 2) * width,
      cy: ((1 - this.shiftY_) / 2) * height,
    };
  }

  /**
   * A record of the camera now, for an image of `width` × `height` pixels
   * (`CameraRecord`): its projection at that size, its pose (copied) in
   * `referenceFrame` at `seconds` on the scene clock, and its distortion.
   * Picks report the one they used (`PickResult.camera`,
   * `CorePick.camera`), in CSS pixels and the view's render root.
   */
  record(
    width: number,
    height: number,
    referenceFrame: FrameKey,
    seconds: number,
  ): CameraRecord {
    return {
      width,
      height,
      projection: {
        matrix: this.projection(new Float64Array(16), width / height),
        near: this.near,
        far: this.far,
      },
      pose: {
        position: Float64Array.from(this.position),
        direction: Float64Array.from(this.direction),
        up: Float64Array.from(this.up),
        right: Float64Array.from(this.right),
        referenceFrame,
        seconds,
      },
      distortion: NO_DISTORTION,
    };
  }

  /**
   * @internal The lens is the symmetric one of `fov`: the principal point
   * centered, the pixels square (`setIntrinsics`), and no projection given
   * or orthographic.
   */
  get centered(): boolean {
    return (
      this.given_ === undefined &&
      this.ortho_ === undefined &&
      this.shiftX_ === 0 &&
      this.shiftY_ === 0 &&
      this.pixelAspect_ === 1
    );
  }

  /**
   * @internal The principal point's offset from the view's center, in
   * normalized device coordinates (y up): 0 while centered.
   */
  get shiftX(): number {
    return this.shiftX_;
  }
  /** @internal As `shiftX`, up. */
  get shiftY(): number {
    return this.shiftY_;
  }
  /** @internal fy / fx: 1 for square pixels. */
  get pixelAspect(): number {
    return this.pixelAspect_;
  }

  /**
   * @internal What a view at `aspect` sees through, derived from its
   * projection matrix (`CameraLens`): where its rays start and which way
   * they run, its depth's distances and its planes. The field of view's
   * projection gives its tangents as it always has, bit for bit.
   */
  lens(aspect: number, out: CameraLens = newLens()): CameraLens {
    const given = this.given_;
    if (given) {
      return lensOf(given.matrix, given.near, given.far, out);
    }
    const ortho = this.ortho_;
    if (ortho) {
      return lensOf(
        this.orthographicMatrix(scratchOrtho, aspect),
        ortho.near,
        ortho.far,
        out,
      );
    }
    const tanY = Math.tan(this.fovy(aspect) / 2);
    out.tanX = tanY * aspect * this.pixelAspect_;
    out.tanY = tanY;
    out.shiftX = this.shiftX_;
    out.shiftY = this.shiftY_;
    out.spanX = 0;
    out.spanY = 0;
    out.offsetX = 0;
    out.offsetY = 0;
    // `perspectiveReverseZInfinite`'s depth and w rows.
    out.zz = 0;
    out.zw = this.near_;
    out.wz = -1;
    out.ww = 0;
    out.near = this.near_;
    out.far = Infinity;
    return out;
  }

  /**
   * Vertical field of view for an aspect ratio, as computed by 1.x. For a
   * given projection (`setProjection`), its rays' spread up and down
   * (0 where they are parallel); 0 for an orthographic one
   * (`setOrthographic`).
   */
  fovy(aspect: number): number {
    if (this.ortho_) {
      return 0;
    }
    const given = this.given_;
    if (given) {
      const m = given.matrix;
      return 2 * Math.atan(-m[11]! / m[5]!);
    }
    return aspect <= 1
      ? this.fov
      : Math.atan(Math.tan(this.fov * 0.5) / aspect) * 2.0;
  }

  /**
   * Points the camera at `target` from `range` meters away, with heading
   * (clockwise from north) and pitch (negative looks down) in the target's
   * east-north-up frame. Same convention as 1.x `HeadingPitchRange`.
   */
  lookAt(
    target: Vec3,
    heading: number,
    pitch: number,
    range: number,
    ellipsoid = Ellipsoid.WGS84,
  ): this {
    const enu = eastNorthUpToFixedFrame(target, ellipsoid, scratchMat);
    const p = Math.min(Math.max(pitch, -Math.PI / 2), Math.PI / 2);
    const h = heading - Math.PI / 2;
    // Offset in ENU, matching 1.x offsetFromHeadingPitchRange.
    const ox = -range * Math.cos(p) * Math.cos(h);
    const oy = range * Math.cos(p) * Math.sin(h);
    const oz = -range * Math.sin(p);
    const localUp = v3.set(scratchA, enu[8]!, enu[9]!, enu[10]!);
    v3.set(
      this.position,
      target[0]! + enu[0]! * ox + enu[4]! * oy + enu[8]! * oz,
      target[1]! + enu[1]! * ox + enu[5]! * oy + enu[9]! * oz,
      target[2]! + enu[2]! * ox + enu[6]! * oy + enu[10]! * oz,
    );
    v3.normalize(this.direction, v3.sub(this.direction, target, this.position));
    return this.orient(localUp);
  }

  /**
   * `lookAt` in a given frame instead of the ellipsoid's east-north-up:
   * `up` and `north` are perpendicular unit vectors (Earth-fixed), and east
   * is `north × up`. Heading turns about `up`, clockwise from `north` seen
   * from above (from +up); pitch is from the plane perpendicular to `up`
   * (negative looks toward -up). The camera stays unrolled about `up`.
   */
  lookAtInFrame(
    target: Vec3,
    heading: number,
    pitch: number,
    range: number,
    north: Vec3,
    up: Vec3,
  ): this {
    const east = v3.cross(scratchA, north, up);
    const p = Math.min(Math.max(pitch, -Math.PI / 2), Math.PI / 2);
    const h = heading - Math.PI / 2;
    // The same offset as `lookAt`, in (east, north, up).
    const ox = -range * Math.cos(p) * Math.cos(h);
    const oy = range * Math.cos(p) * Math.sin(h);
    const oz = -range * Math.sin(p);
    for (let i = 0; i < 3; i++) {
      this.position[i] =
        target[i]! + east[i]! * ox + north[i]! * oy + up[i]! * oz;
    }
    v3.normalize(this.direction, v3.sub(this.direction, target, this.position));
    return this.orient(up);
  }

  /** Re-derives right/up from `direction` and a reference up vector. */
  orient(referenceUp: Vec3): this {
    v3.cross(this.right, this.direction, referenceUp);
    if (v3.length(this.right) < 1e-10) {
      // Looking straight along the reference up; pick any perpendicular.
      v3.cross(this.right, this.direction, v3.set(scratchB, 1, 0, 0));
    }
    v3.normalize(this.right, this.right);
    v3.normalize(this.up, v3.cross(this.up, this.right, this.direction));
    this.version++;
    return this;
  }

  /** Rotates position and orientation about `axis` (through the Earth's center). */
  rotateAroundCenter(axis: Vec3, angle: number): this {
    rotate(this.position, axis, angle);
    rotate(this.direction, axis, angle);
    rotate(this.up, axis, angle);
    rotate(this.right, axis, angle);
    this.version++;
    return this;
  }

  /** Rotation-only view matrix (camera at the origin). */
  viewRotation(out: Mat4): Mat4 {
    return m4.viewRotation(out, this.direction, this.up, this.right);
  }

  /**
   * The projection matrix for a view at `aspect` (`CameraProjection` says
   * its convention: column-major, WebGPU clip space, reversed depth). A
   * given one (`setProjection`) as given; an orthographic one
   * (`setOrthographic`) made for `aspect`. Otherwise the field of view's,
   * with an infinite far plane: with a centered principal point and square
   * pixels (the default) it is exactly `mat4.perspectiveReverseZInfinite`
   * of `fovy(aspect)`.
   */
  projection(out: Mat4, aspect: number): Mat4 {
    if (this.given_) {
      return m4.copy(out, this.given_.matrix);
    }
    if (this.ortho_) {
      return this.orthographicMatrix(out, aspect);
    }
    m4.perspectiveReverseZInfinite(out, this.fovy(aspect), aspect, this.near);
    if (this.pixelAspect_ !== 1) {
      out[0] = out[0]! / this.pixelAspect_;
    }
    // The principal point's offset: x_ndc gains shiftX (w is the depth).
    if (this.shiftX_ !== 0) {
      out[8] = -this.shiftX_;
    }
    if (this.shiftY_ !== 0) {
      out[9] = -this.shiftY_;
    }
    return out;
  }

  /** The orthographic projection (`setOrthographic`) for `aspect`, into `out`. */
  private orthographicMatrix(out: Float64Array, aspect: number): Float64Array {
    const { height, near, far } = this.ortho_!;
    const halfY = height / 2,
      halfX = halfY * usableAspect(aspect);
    return writeOrthographic(out, -halfX, halfX, -halfY, halfY, near, far);
  }

  /**
   * World-space (camera-relative) frustum planes as (nx, ny, nz, d) with
   * normals pointing inward: left, right, bottom, top, near, derived from
   * the projection matrix (`lensPlanes`). The far plane is left out.
   * `widen` scales the view about its center (1: the view itself).
   */
  frustumPlanes<T extends Float32Array | Float64Array>(
    out: T,
    aspect: number,
    widen = 1,
  ): T {
    return lensPlanes(
      this.lens(aspect, scratchLens),
      this.direction,
      this.up,
      this.right,
      out,
      widen,
    );
  }

  /**
   * World-space direction of the ray through a normalized viewport point
   * (x, y in [-1, 1], y up), unit length. Where the rays don't all start at
   * the camera's position (an orthographic), `ray` gives its origin too.
   */
  rayDirection(ndcX: number, ndcY: number, aspect: number, out: Vec3): Vec3 {
    const lens = this.lens(aspect, scratchLens);
    const x = (ndcX - lens.shiftX) * lens.tanX,
      y = (ndcY - lens.shiftY) * lens.tanY;
    for (let i = 0; i < 3; i++) {
      out[i] = this.direction[i]! + this.right[i]! * x + this.up[i]! * y;
    }
    return v3.normalize(out, out);
  }

  /**
   * @experimental The ray through a normalized viewport point (x, y in
   * [-1, 1], y up), derived from the projection matrix: its origin into
   * `origin` (Earth-fixed meters) and its unit direction into `direction`.
   * The origin is where the ray crosses the camera's plane (the camera's
   * position through one eye point; across the view for an orthographic,
   * whose rays are parallel), or the near plane where that is behind the
   * camera (an orthographic's may be): everything the view draws on the
   * ray is at or past the origin.
   */
  ray(
    ndcX: number,
    ndcY: number,
    aspect: number,
    origin: Vec3,
    direction: Vec3,
  ): void {
    const lens = this.lens(aspect, scratchLens);
    const start = lensStart(lens);
    const ox =
        ndcX * lens.spanX +
        lens.offsetX +
        start * (ndcX - lens.shiftX) * lens.tanX,
      oy =
        ndcY * lens.spanY +
        lens.offsetY +
        start * (ndcY - lens.shiftY) * lens.tanY;
    for (let i = 0; i < 3; i++) {
      origin[i] =
        this.position[i]! +
        this.right[i]! * ox +
        this.up[i]! * oy +
        this.direction[i]! * start;
    }
    this.rayDirection(ndcX, ndcY, aspect, direction);
  }
}

/**
 * @experimental An orthographic projection by its height
 * (`Camera.setOrthographic`): `height` meters tall in the view's plane, as
 * wide as the view's aspect makes it, with finite `near` and `far` planes
 * (meters along the view direction; near may be behind the camera).
 */
export interface CameraOrthographic {
  readonly height: number;
  readonly near: number;
  readonly far: number;
}

/** Where a camera is and which way it looks (Earth-fixed, float64). */
export interface CameraPose {
  readonly position: ArrayLike<number>;
  readonly direction: ArrayLike<number>;
  readonly up: ArrayLike<number>;
  readonly right: ArrayLike<number>;
}

/**
 * A pinhole's intrinsics for an image of `width` × `height` pixels: the focal
 * lengths `fx` and `fy` and the principal point (`cx`, `cy`), in pixels.
 * Pixels are counted from the image's top-left corner, y down, so a centered
 * principal point is at (width / 2, height / 2). OpenCV counts from the
 * first pixel's center: add 0.5 to its `cx` and `cy`.
 */
export interface CameraIntrinsics {
  readonly width: number;
  readonly height: number;
  readonly fx: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
}

/**
 * A lens distortion model's name (`CameraDistortion`): `"none"`; OpenCV's
 * pinhole model (`"opencvPinhole"`: k1, k2, p1, p2, k3, then k4 to k6 if
 * rational), or OpenCV's fisheye model (`"opencvFisheye"`: k1 to k4). Only
 * `"none"` is built: the others are refused by name.
 */
export type CameraDistortionModel = "none" | "opencvPinhole" | "opencvFisheye";

/** A lens distortion: its model's name and coefficients, in the model's order. */
export interface CameraDistortion {
  readonly model: CameraDistortionModel;
  readonly coefficients: readonly number[];
}

/** A camera record's pose (`CameraRecord.pose`): where, which way, in which reference frame, and when. */
export interface CameraRecordPose extends CameraPose {
  /** Meters, float64, in `referenceFrame`. */
  readonly position: Float64Array;
  readonly direction: Float64Array;
  readonly up: Float64Array;
  readonly right: Float64Array;
  /** The reference frame the pose's numbers are in (for a pick, the view's render root). */
  readonly referenceFrame: FrameKey;
  /** The scene clock's seconds the pose is at (0 without a clock). */
  readonly seconds: number;
}

/**
 * Everything needed to project a point into an image, and back: the image's
 * size, the projection (a general projective matrix with its near and far
 * planes, `CameraProjection`; no kind), the pose (with its reference frame
 * and time) and the lens distortion. Camera.record makes one; picks report
 * the one they used. One pose covers the whole image: rolling shutter is
 * out of scope.
 */
export interface CameraRecord {
  /** The image's size, pixels. */
  readonly width: number;
  readonly height: number;
  /** @experimental The projection the image was made with, at its size. */
  readonly projection: CameraProjection;
  readonly pose: CameraRecordPose;
  readonly distortion: CameraDistortion;
}

const NO_DISTORTION: CameraDistortion = Object.freeze({
  model: "none",
  coefficients: Object.freeze([]) as readonly number[],
});

/**
 * @internal Refuses a distortion that isn't built, by its model's name (only
 * `"none"` is), and a name that isn't a model.
 */
export function checkDistortion(distortion: CameraDistortion): void {
  const model: string = distortion.model;
  if (model === "none") {
    return;
  }
  if (model === "opencvPinhole" || model === "opencvFisheye") {
    throw new Error(
      `The "${model}" distortion model is not built yet: only "none" is.`,
    );
  }
  throw new Error(
    `"${model}" is not a distortion model: "none", "opencvPinhole" or "opencvFisheye".`,
  );
}

/**
 * Projects an Earth-fixed point for a camera pose with vertical field of view
 * `fovy` onto a view of `width` × `height` pixels: writes x and y (from the
 * top-left, y down) into `out` and returns the point's depth along the view
 * direction, in meters. A depth that is not positive means the point is not in
 * front of the camera, and `out` is then left as it was.
 *
 * With a `CameraRecord` instead, it projects through the record's pose and
 * projection matrix (any projection: perspective, orthographic or off-axis)
 * onto its image, and returns the point's distance along the view
 * direction; it returns NaN for a point behind the eye (w not positive),
 * `out` left as it was. A distortion that isn't built is refused by name.
 * A pick's camera (a pose with its `projection`, `width` and `height`, as
 * `PickCamera`) projects the same way.
 */
export function projectToPixel(
  pose: CameraPose,
  fovy: number,
  width: number,
  height: number,
  point: ArrayLike<number>,
  out: Float64Array,
): number;
export function projectToPixel(
  record:
    | CameraRecord
    | (CameraPose & {
        readonly projection: CameraProjection;
        readonly width: number;
        readonly height: number;
      }),
  point: ArrayLike<number>,
  out: Float64Array,
): number;
export function projectToPixel(
  ...args:
    | [CameraPose, number, number, number, ArrayLike<number>, Float64Array]
    | [
        (
          | CameraRecord
          | (CameraPose & {
              readonly projection: CameraProjection;
              readonly width: number;
              readonly height: number;
            })
        ),
        ArrayLike<number>,
        Float64Array,
      ]
): number {
  if (args.length === 3) {
    const [record, point, out] = args;
    if ("distortion" in record) {
      checkDistortion(record.distortion);
    }
    return projectThroughMatrix(
      "pose" in record ? record.pose : record,
      record.projection.matrix,
      record.width,
      record.height,
      point,
      out,
    );
  }
  const [pose, fovy, width, height, point, out] = args;
  const e = pose.position,
    d = pose.direction,
    u = pose.up,
    r = pose.right;
  const x = point[0]! - e[0]!,
    y = point[1]! - e[1]!,
    z = point[2]! - e[2]!;
  const depth = x * d[0]! + y * d[1]! + z * d[2]!;
  if (!(depth > 0)) {
    return depth;
  }
  const t = Math.tan(fovy / 2) * depth;
  const ndcX = (x * r[0]! + y * r[1]! + z * r[2]!) / (t * (width / height));
  const ndcY = (x * u[0]! + y * u[1]! + z * u[2]!) / t;
  out[0] = ((ndcX + 1) / 2) * width;
  out[1] = ((1 - ndcY) / 2) * height;
  return depth;
}

/**
 * @internal `projectToPixel` through a pose and a projection matrix
 * (`CameraProjection`'s convention) onto a `width` × `height` image: pixels
 * from the top-left, y down, into `out`; returns the point's distance along
 * the view direction, or NaN behind the eye (w not positive, `out` as it
 * was).
 */
export function projectThroughMatrix(
  pose: CameraPose,
  m: ArrayLike<number>,
  width: number,
  height: number,
  point: ArrayLike<number>,
  out: Float64Array,
): number {
  const { position: e, direction: d, up: u, right: r } = pose;
  const px = point[0]! - e[0]!,
    py = point[1]! - e[1]!,
    pz = point[2]! - e[2]!;
  // View space: x right, y up, z back (−distance).
  const x = px * r[0]! + py * r[1]! + pz * r[2]!;
  const y = px * u[0]! + py * u[1]! + pz * u[2]!;
  const s = px * d[0]! + py * d[1]! + pz * d[2]!;
  const w = m[3]! * x + m[7]! * y - m[11]! * s + m[15]!;
  if (!(w > 0)) {
    return NaN;
  }
  const cx = m[0]! * x + m[4]! * y - m[8]! * s + m[12]!;
  const cy = m[1]! * x + m[5]! * y - m[9]! * s + m[13]!;
  out[0] = ((cx / w + 1) / 2) * width;
  out[1] = ((1 - cy / w) / 2) * height;
  return s;
}

/**
 * @internal The centered intrinsics, with square pixels, of a vertical field
 * of view `fovy` (radians) for a `width` × `height` image.
 */
export function centeredIntrinsics(
  fovy: number,
  width: number,
  height: number,
): CameraIntrinsics {
  const fy = height / (2 * Math.tan(fovy / 2));
  return { width, height, fx: fy, fy, cx: width / 2, cy: height / 2 };
}

/** The field of view's near plane until one is set (1.x's), meters. */
const DEFAULT_NEAR = 0.1;
const scratchMat = m4.mat4();
const scratchLens = newLens();
const scratchOrtho = new Float64Array(16);
const scratchA = v3.vec3();
const scratchB = v3.vec3();

/** Rodrigues rotation of `v` about unit `axis`, in place. */
function rotate(v: Vec3, axis: Vec3, angle: number): void {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const k = axis;
  const kv = v3.cross(scratchA, k, v);
  const kdv = v3.dot(k, v);
  for (let i = 0; i < 3; i++) {
    v[i] = v[i]! * c + kv[i]! * s + k[i]! * kdv * (1 - c);
  }
}
