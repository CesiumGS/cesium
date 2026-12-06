// A camera's projection as one general 4×4 projective matrix (CS-1117,
// CS-1122 A), its constructors, and what the engine derives from it: ray
// origins and directions, depth to distance and back, the frustum's planes
// and the size of a pixel. Nothing here, and nothing that reads it, asks
// what kind of projection a matrix is: a perspective, an orthographic and
// an off-axis matrix all go through the same arithmetic.
import type { CameraIntrinsics } from "./Camera.ts";

/**
 * @experimental A camera's projection: a 4×4 projective matrix from view
 * space to clip space, with its near and far planes.
 *
 * - `matrix`: 16 numbers, column-major (element `[column * 4 + row]`), as
 *   every matrix in the engine is.
 * - View space: the camera at the origin, x right, y up, looking down −z
 *   (`Camera.viewRotation`).
 * - Clip space: WebGPU's. After the divide by w, x and y run from −1 to 1
 *   (y up), and depth from 0 to 1, reversed: 1 at `near`, 0 at `far`.
 * - `near` and `far`: the planes' distances along the view direction,
 *   meters. `far` may be `Infinity` where w grows with distance (a
 *   perspective); it is finite otherwise.
 *
 * The matrix may be any projective one whose image is not sheared or turned
 * (x and y don't mix), whose near and far planes face the camera (depth and
 * w don't depend on x or y), and whose rays are either parallel to the view
 * direction or meet at one point on its axis. That covers pinhole
 * intrinsics, orthographic extents and off-axis frusta, and tiles of any of
 * them. `projectionFromMatrix` checks one.
 */
export interface CameraProjection {
  readonly matrix: Float64Array;
  readonly near: number;
  readonly far: number;
}

/**
 * @experimental A rectangle in the view's plane (`projectionFromOrthographic`,
 * `projectionFromFrustum`): its left, right, bottom and top edges, meters,
 * x right and y up from the view direction's axis.
 */
export interface ProjectionExtents {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

// The matrix's elements, column-major: x row (0, 4, 8, 12), y row (1, 5, 9,
// 13), depth row (2, 6, 10, 14), w row (3, 7, 11, 15).
const XX = 0,
  YY = 5,
  XZ = 8,
  YZ = 9,
  ZZ = 10,
  WZ = 11,
  XW = 12,
  YW = 13,
  ZW = 14,
  WW = 15;
/** The elements that must be 0: x and y don't mix, and depth and w read neither. */
const ZERO = [1, 2, 3, 4, 6, 7] as const;

/**
 * Writes the depth and w rows' depth terms so that depth is 1 at `near` and
 * 0 at `far` (reversed), keeping the w row: depth(s) = (zw − zz·s) /
 * (ww − wz·s) for a distance s along the view direction.
 */
function writeDepthRows(m: Float64Array, near: number, far: number): void {
  const w = m[WW]! - m[WZ]! * near;
  if (far === Infinity) {
    m[ZZ] = 0;
    m[ZW] = w;
  } else {
    m[ZZ] = w / (far - near);
    m[ZW] = m[ZZ]! * far;
  }
}

function checkPlanes(name: string, near: number, far: number): void {
  if (!Number.isFinite(near) || !(far > near) || Number.isNaN(far)) {
    throw new RangeError(
      `${name}: near (${near}) must be finite and far (${far}) beyond it.`,
    );
  }
}

function checkExtents(name: string, e: ProjectionExtents): void {
  const { left, right, bottom, top } = e;
  if (
    ![left, right, bottom, top].every(Number.isFinite) ||
    !(right > left) ||
    !(top > bottom)
  ) {
    throw new RangeError(
      `${name}: the extents must be finite, with right > left and top > bottom (${left}, ${right}, ${bottom}, ${top}).`,
    );
  }
}

/**
 * @experimental A pinhole's projection from its intrinsics (CS-814's
 * `CameraIntrinsics`, in pixels from the image's top-left corner, y down)
 * for an image of `width` × `height`, with near and far planes (meters;
 * `far` may be `Infinity`, the default).
 */
export function projectionFromIntrinsics(
  intrinsics: CameraIntrinsics,
  near: number,
  far = Infinity,
): CameraProjection {
  const { width, height, fx, fy, cx, cy } = intrinsics;
  for (const [name, value] of [
    ["width", width],
    ["height", height],
    ["fx", fx],
    ["fy", fy],
  ] as const) {
    if (!(value > 0) || !Number.isFinite(value)) {
      throw new RangeError(
        `projectionFromIntrinsics: ${name} must be a positive, finite number of pixels, not ${value}.`,
      );
    }
  }
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
    throw new RangeError(
      `projectionFromIntrinsics: the principal point (${cx}, ${cy}) must be finite.`,
    );
  }
  checkPlanes("projectionFromIntrinsics", near, far);
  if (!(near > 0)) {
    throw new RangeError(
      `projectionFromIntrinsics: near (${near}) must be in front of the pinhole.`,
    );
  }
  const m = new Float64Array(16);
  m[XX] = (2 * fx) / width;
  m[YY] = (2 * fy) / height;
  // The principal point's offset from the center, in NDC (y up).
  m[XZ] = 1 - (2 * cx) / width;
  m[YZ] = (2 * cy) / height - 1;
  m[WZ] = -1;
  writeDepthRows(m, near, far);
  return { matrix: m, near, far };
}

/**
 * @experimental An orthographic projection of `extents` (meters, in the
 * view's plane; off center if they are), with finite near and far planes
 * (meters along the view direction; near may be behind the camera).
 */
export function projectionFromOrthographic(
  extents: ProjectionExtents,
  near: number,
  far: number,
): CameraProjection {
  checkExtents("projectionFromOrthographic", extents);
  checkPlanes("projectionFromOrthographic", near, far);
  if (far === Infinity) {
    throw new RangeError(
      "projectionFromOrthographic: far must be finite: depth can't reach an infinite far plane without perspective.",
    );
  }
  const { left, right, bottom, top } = extents;
  const m = new Float64Array(16);
  writeOrthographic(m, left, right, bottom, top, near, far);
  return { matrix: m, near, far };
}

/**
 * @internal Writes an orthographic projection of the extents (meters, in
 * the view's plane) with finite near and far planes into `m`, every other
 * element 0. The caller checks the extents and planes.
 */
export function writeOrthographic(
  m: Float64Array,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Float64Array {
  m.fill(0);
  m[XX] = 2 / (right - left);
  m[YY] = 2 / (top - bottom);
  m[XW] = -(right + left) / (right - left);
  m[YW] = -(top + bottom) / (top - bottom);
  m[WW] = 1;
  writeDepthRows(m, near, far);
  return m;
}

/**
 * @internal Refuses an orthographic view's height and planes, by name, that
 * no matrix can be made from: a height that isn't positive and finite, and
 * planes that aren't finite with far beyond near.
 */
export function checkOrthographic(
  name: string,
  height: number,
  near: number,
  far: number,
): void {
  if (!(height > 0) || !Number.isFinite(height)) {
    throw new RangeError(
      `${name}: the height must be a positive, finite number of meters, not ${height}.`,
    );
  }
  checkPlanes(name, near, far);
  if (far === Infinity) {
    throw new RangeError(
      `${name}: far must be finite: depth can't reach an infinite far plane without perspective.`,
    );
  }
}

/**
 * @internal The aspect a view's projection is made for: `aspect` where it
 * is positive and finite, 1 otherwise (a viewport 0 px tall), so no plane
 * or extent is NaN.
 */
export function usableAspect(aspect: number): number {
  return aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
}

/**
 * @experimental An orthographic projection centered on the view direction,
 * `height` meters tall in the view's plane and `height × aspect` wide, with
 * finite near and far planes (meters along the view direction; near may be
 * behind the camera). What `Camera.setOrthographic` makes for a view at
 * `aspect`. An aspect that isn't positive and finite (a viewport 0 px tall)
 * is taken as 1.
 */
export function projectionFromOrthographicHeight(
  height: number,
  aspect: number,
  near: number,
  far: number,
): CameraProjection {
  checkOrthographic("projectionFromOrthographicHeight", height, near, far);
  const halfY = height / 2,
    halfX = halfY * usableAspect(aspect);
  const m = new Float64Array(16);
  writeOrthographic(m, -halfX, halfX, -halfY, halfY, near, far);
  return { matrix: m, near, far };
}

/**
 * @experimental An off-axis perspective projection: `extents` is the window
 * on the near plane (meters, as OpenGL's `glFrustum`), with near and far
 * planes (meters; `far` may be `Infinity`, the default). A tile of a larger
 * image is the tile's window.
 */
export function projectionFromFrustum(
  extents: ProjectionExtents,
  near: number,
  far = Infinity,
): CameraProjection {
  checkExtents("projectionFromFrustum", extents);
  checkPlanes("projectionFromFrustum", near, far);
  if (!(near > 0)) {
    throw new RangeError(
      `projectionFromFrustum: near (${near}) must be in front of the eye.`,
    );
  }
  const { left, right, bottom, top } = extents;
  const m = new Float64Array(16);
  m[XX] = (2 * near) / (right - left);
  m[YY] = (2 * near) / (top - bottom);
  m[XZ] = (right + left) / (right - left);
  m[YZ] = (top + bottom) / (top - bottom);
  m[WZ] = -1;
  writeDepthRows(m, near, far);
  return { matrix: m, near, far };
}

/**
 * @experimental A projection from a matrix as given (see `CameraProjection`
 * for its convention), its near and far planes read from it. A matrix the
 * engine can't derive rays, depth and planes from is refused, with why.
 */
export function projectionFromMatrix(
  matrix: ArrayLike<number>,
): CameraProjection {
  const m = Float64Array.from(matrix);
  const refuse = (why: string): never => {
    throw new RangeError(`projectionFromMatrix: ${why}`);
  };
  if (m.length !== 16 || !m.every(Number.isFinite)) {
    refuse("a projection is 16 finite numbers, column-major.");
  }
  for (const i of ZERO) {
    if (m[i] !== 0) {
      refuse(
        `element ${i} is ${m[i]}, not 0: the image may not be sheared or turned (turn the camera instead), and depth and w may depend only on the view depth.`,
      );
    }
  }
  if (!(m[XX]! > 0) || !(m[YY]! > 0)) {
    refuse("the x and y scales (elements 0 and 5) must be positive.");
  }
  if (!(m[WZ]! <= 0)) {
    refuse("w (element 11) must not shrink with distance in front.");
  }
  if (m[WZ] === 0 && (m[XZ] !== 0 || m[YZ] !== 0)) {
    refuse(
      "with w constant (no perspective), x and y may not lean with depth (elements 8 and 9): an oblique projection's rays don't meet a single axis.",
    );
  }
  const zz = m[ZZ]!,
    zw = m[ZW]!,
    wz = m[WZ]!,
    ww = m[WW]!;
  // depth(s) = (zw − zz·s) / (ww − wz·s): 0 at far, 1 at near.
  const far = zz === 0 ? Infinity : zw / zz;
  const near = (zw - ww) / (zz - wz);
  if (!Number.isFinite(near) || !(far > near)) {
    refuse(
      `its depth must run from 1 at the near plane to 0 at the far plane (reversed), and near (${near}) must lie in front of far (${far}).`,
    );
  }
  if (!(ww - wz * near > 0)) {
    refuse("w must be positive from the near plane on.");
  }
  if (far === Infinity && wz === 0) {
    refuse("an infinite far plane needs w to grow with distance.");
  }
  return { matrix: m, near, far };
}

/**
 * @experimental `projection` with other near and far planes: the depth rows
 * written again, x, y and w kept.
 */
export function projectionWithPlanes(
  projection: CameraProjection,
  near: number,
  far: number,
): CameraProjection {
  checkPlanes("projectionWithPlanes", near, far);
  const m = Float64Array.from(projection.matrix);
  if (far === Infinity && m[WZ] === 0) {
    throw new RangeError(
      "projectionWithPlanes: far must be finite: depth can't reach an infinite far plane without perspective.",
    );
  }
  if (!(m[WW]! - m[WZ]! * near > 0)) {
    throw new RangeError(
      `projectionWithPlanes: near (${near}) must be in front of the eye.`,
    );
  }
  writeDepthRows(m, near, far);
  return { matrix: m, near, far };
}

/**
 * @internal What the engine derives from a projection: a view's rays, its
 * depth's distances, its planes and its pixels' size. Camera space here: x
 * along `right`, y along `up`, s along the view direction (forward, s = −z).
 *
 * A ray through NDC (x, y) starts at `right · (x · spanX + offsetX) + up ·
 * (y · spanY + offsetY)` from the camera's position, and runs along
 * `forward + right · (x − shiftX) · tanX + up · (y − shiftY) · tanY`.
 * Through one eye point (a perspective) the spans and offsets are 0; for
 * parallel rays (an orthographic) the tangents are.
 *
 * A depth d is at distance `(zw − d · ww) / (zz − d · wz)` along the view
 * (`lensDistance`); the four are the matrix's depth and w rows' terms.
 */
export interface CameraLens {
  tanX: number;
  tanY: number;
  shiftX: number;
  shiftY: number;
  spanX: number;
  spanY: number;
  offsetX: number;
  offsetY: number;
  zz: number;
  zw: number;
  wz: number;
  ww: number;
  near: number;
  far: number;
}

/** @internal A lens to write into (`Camera.lens`'s `out`): a centered perspective. */
export function newLens(): CameraLens {
  return {
    tanX: 1,
    tanY: 1,
    shiftX: 0,
    shiftY: 0,
    spanX: 0,
    spanY: 0,
    offsetX: 0,
    offsetY: 0,
    zz: 0,
    zw: 0.1,
    wz: -1,
    ww: 0,
    near: 0.1,
    far: Infinity,
  };
}

/**
 * @internal The lens of a projection matrix (`projectionFromMatrix`'s
 * family), into `out`.
 */
export function lensOf(
  m: ArrayLike<number>,
  near: number,
  far: number,
  out: CameraLens = newLens(),
): CameraLens {
  const xx = m[XX]!,
    yy = m[YY]!,
    wz = m[WZ]!,
    ww = m[WW]!;
  // From x_ndc = (xx·X + xz·Z + xw) / (wz·Z + ww), with Z = −s: X =
  // s · (xz − x_ndc·wz) / xx + (x_ndc·ww − xw) / xx.
  out.tanX = -wz / xx;
  out.tanY = -wz / yy;
  out.shiftX = wz !== 0 ? m[XZ]! / wz : 0;
  out.shiftY = wz !== 0 ? m[YZ]! / wz : 0;
  out.spanX = ww / xx;
  out.spanY = ww / yy;
  out.offsetX = -m[XW]! / xx;
  out.offsetY = -m[YW]! / yy;
  out.zz = m[ZZ]!;
  out.zw = m[ZW]!;
  out.wz = wz;
  out.ww = ww;
  out.near = near;
  out.far = far;
  return out;
}

/**
 * @internal The lens of a window of the view (`x0` to `x1` across, `y0` to
 * `y1` up, in the view's NDC) as a view of its own, into `out`: its NDC −1
 * to 1 are the window's edges. Its planes (`lensPlanes`) bound what the
 * window's pixels show, whatever the projection.
 */
export function lensWindow(
  lens: CameraLens,
  [x0, x1, y0, y1]: readonly [number, number, number, number],
  out: CameraLens = newLens(),
): CameraLens {
  // Window NDC u is view NDC c + h·u: a slope (c + h·u − shift)·tan is
  // (u − (shift − c) / h)·(h·tan), and an origin (c + h·u)·span + offset is
  // u·(h·span) + (c·span + offset).
  const cx = (x0 + x1) / 2,
    hx = (x1 - x0) / 2,
    cy = (y0 + y1) / 2,
    hy = (y1 - y0) / 2;
  Object.assign(out, lens);
  out.tanX = hx * lens.tanX;
  out.tanY = hy * lens.tanY;
  out.shiftX = (lens.shiftX - cx) / hx;
  out.shiftY = (lens.shiftY - cy) / hy;
  out.spanX = hx * lens.spanX;
  out.spanY = hy * lens.spanY;
  out.offsetX = cx * lens.spanX + lens.offsetX;
  out.offsetY = cy * lens.spanY + lens.offsetY;
  return out;
}

/**
 * @internal Where rays start along the view (meters): the camera's plane,
 * or the near plane where that is behind it (an orthographic's may be).
 * Everything drawn is on a ray at or past it.
 */
export function lensStart(lens: CameraLens): number {
  return Math.min(lens.near, 0);
}

/**
 * @internal The distance along the view direction (meters) of a depth
 * buffer's value: `near / depth` for a perspective with an infinite far
 * plane, exactly. Infinite at a perspective's depth 0.
 */
export function lensDistance(lens: CameraLens, depth: number): number {
  return (lens.zw - depth * lens.ww) / (lens.zz - depth * lens.wz);
}

/** @internal The depth buffer's value at a distance along the view (`lensDistance`'s inverse). */
export function lensDepth(lens: CameraLens, distance: number): number {
  return (lens.zw - lens.zz * distance) / (lens.ww - lens.wz * distance);
}

/**
 * @internal A ray through NDC (`ndcX`, `ndcY`, y up) in camera space: its
 * origin's offsets along right and up from the camera's position (`origin`,
 * x and y), and its direction's along right and up per meter forward
 * (`slope`, x and y).
 */
export function lensRay(
  lens: CameraLens,
  ndcX: number,
  ndcY: number,
  origin: Float64Array,
  slope: Float64Array,
): void {
  origin[0] = ndcX * lens.spanX + lens.offsetX;
  origin[1] = ndcY * lens.spanY + lens.offsetY;
  slope[0] = (ndcX - lens.shiftX) * lens.tanX;
  slope[1] = (ndcY - lens.shiftY) * lens.tanY;
}

/**
 * @internal NDC (y up) of a camera-space point (x right, y up, s forward)
 * into `out`; returns w (positive: in front of the eye, or any point for
 * parallel rays).
 */
export function lensProject(
  lens: CameraLens,
  x: number,
  y: number,
  s: number,
  out: Float64Array,
): number {
  // The view's half size at s, per NDC unit, and where its center is.
  const w = lens.ww - lens.wz * s;
  const sx = lens.spanX + lens.tanX * s;
  const sy = lens.spanY + lens.tanY * s;
  out[0] = (x - lens.offsetX + lens.shiftX * lens.tanX * s) / sx;
  out[1] = (y - lens.offsetY + lens.shiftY * lens.tanY * s) / sy;
  return w;
}

/**
 * @internal Meters across one NDC unit, up, at a distance `s` along the view
 * (half the view's height there): `tanY · s` for a perspective, the half
 * extent for an orthographic. A pixel is twice this over the height in
 * pixels.
 */
export function lensHalfHeight(lens: CameraLens, s: number): number {
  return lens.spanY + lens.tanY * s;
}

/**
 * @internal The frustum's side and near planes in camera-relative world
 * space, (nx, ny, nz, d) with normals inward (a point p relative to the
 * camera is inside where n · p + d ≥ 0): left, right, bottom, top, near.
 * The far plane is left out (infinite, or not culled against). `widen`
 * scales the view about its center in NDC (1: the view itself): its edges
 * move to NDC ±widen, so an off-center tile's far edge moves out as its
 * near one does.
 */
export function lensPlanes<T extends Float32Array | Float64Array>(
  lens: CameraLens,
  forward: ArrayLike<number>,
  up: ArrayLike<number>,
  right: ArrayLike<number>,
  out: T,
  widen = 1,
): T {
  const { tanX, tanY } = lens;
  const spanX = lens.spanX * widen,
    spanY = lens.spanY * widen;
  // Each side's slope, at NDC ±widen: the principal point's offset moves
  // the edges (with it centered and widen 1, each is tanX or tanY exactly).
  const left = (widen + lens.shiftX) * tanX,
    rightSlope = (widen - lens.shiftX) * tanX,
    bottom = (widen + lens.shiftY) * tanY,
    top = (widen - lens.shiftY) * tanY;
  const d = forward,
    u = up,
    x = right;
  // Unnormalized normals first; the side planes' offsets are where the
  // edge rays start (0 through one eye point).
  for (let k = 0; k < 3; k++) {
    out[k] = d[k]! * left + x[k]!;
    out[4 + k] = d[k]! * rightSlope - x[k]!;
    out[8 + k] = d[k]! * bottom + u[k]!;
    out[12 + k] = d[k]! * top - u[k]!;
    out[16 + k] = d[k]!;
  }
  out[3] = spanX - lens.offsetX;
  out[7] = spanX + lens.offsetX;
  out[11] = spanY - lens.offsetY;
  out[15] = spanY + lens.offsetY;
  out[19] = -lens.near;
  for (let i = 0; i < 16; i += 4) {
    const len = Math.sqrt(
      out[i]! * out[i]! + out[i + 1]! * out[i + 1]! + out[i + 2]! * out[i + 2]!,
    );
    out[i] = out[i]! / len;
    out[i + 1] = out[i + 1]! / len;
    out[i + 2] = out[i + 2]! / len;
    out[i + 3] = out[i + 3]! / len;
  }
  return out;
}

const scratchPixelLens = newLens();

/**
 * @internal One pixel's size, up, meters, at a distance along the view
 * through `projection` on an image `height` pixels high: `2 · tan(fovy / 2)
 * · distance / height` for a perspective, the extent over the height for
 * an orthographic.
 */
export function pixelSizeAt(
  projection: CameraProjection,
  distance: number,
  height: number,
): number {
  const lens = lensOf(
    projection.matrix,
    projection.near,
    projection.far,
    scratchPixelLens,
  );
  return (2 * lensHalfHeight(lens, distance)) / height;
}

/**
 * @internal Whether every ray of the lens starts at the camera's position
 * (a perspective with its eye there): what a test from one eye point (the
 * horizon, occluders, the occlusion feedback) needs. Parallel rays (an
 * orthographic) and an eye off the position don't.
 */
export function lensMeetsAtEye(lens: CameraLens): boolean {
  return (
    lens.spanX === 0 &&
    lens.spanY === 0 &&
    lens.offsetX === 0 &&
    lens.offsetY === 0
  );
}
