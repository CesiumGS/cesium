import { CASTER_PLANES } from "../streaming/Stepwise.ts";
import type { Camera } from "./Camera.ts";
import { newLens } from "./projection.ts";
import { shadowTuneRow } from "./shadowTuning.ts";

/** Cascades of the sun's shadow map (each a layer of a 2D array). */
export const SHADOW_CASCADES = 4;
/** Each cascade's resolution, texels. */
export const SHADOW_SIZE = 2048;
/** Bytes of surface.slang's `Shadows` (four matrices, then five vectors). */
export const SHADOWS_SIZE = 4 * 64 + 5 * 16;
/** One view's `Shadows` in the staging buffer (uniform offsets: 256). */
export const SHADOWS_STRIDE = 512;

/**
 * The sun's cascaded shadow maps for one view, fitted each frame: each
 * cascade covers a slice of the view's depth with a sphere (so its size
 * doesn't change as the camera turns), seen from the sun with an
 * orthographic projection whose texels are snapped to a grid fixed on the
 * ground (so shadow edges don't crawl as the camera moves). Everything is
 * camera-relative, as the engine draws: positions near the camera stay
 * small, so float32 keeps the precision on the GPU.
 */
export interface ShadowCascades {
  /** Per cascade: camera-relative position → light clip space (col-major). */
  matrices: Float64Array;
  /** Per cascade: 5 culling planes, camera-relative (inward; 4 floats each). */
  planes: Float32Array[];
  /** Each cascade's far distance along the view, m. */
  splits: Float32Array;
  /** Each cascade's texel size, m (the receivers' normal offset). */
  texels: Float32Array;
  /**
   * Each cascade's sphere's side toward the light, along the light's
   * direction from the camera, m (`casterPlanes`).
   */
  tops: Float32Array;
  /** Distance along the view where shadows start to fade, and end, m. */
  fadeStart: number;
  far: number;
}

export function createShadowCascades(): ShadowCascades {
  return {
    matrices: new Float64Array(16 * SHADOW_CASCADES),
    planes: Array.from({ length: SHADOW_CASCADES }, () => new Float32Array(20)),
    splits: new Float32Array(SHADOW_CASCADES),
    texels: new Float32Array(SHADOW_CASCADES),
    tops: new Float32Array(SHADOW_CASCADES),
    fadeStart: 0,
    far: 0,
  };
}

/**
 * The depth the cascades cover, from the depth the view showed (its
 * nearest and farthest surface along its axis, a frame or so late):
 * Lauritzen, Salvi and Lefohn 2011's sample distribution shadow maps,
 * their splits (the cascades' texels go where the surfaces are, not from
 * a meter in front of the camera). With room for the camera's motion (a
 * fifth nearer, a quarter farther), in steps of a quarter octave, and
 * steady: it widens at once and narrows only when a step and a half too
 * wide, so the splits don't wobble as the view moves. Undefined without
 * a reading.
 */
export function shadowRange(
  previous: { near: number; far: number } | undefined,
  shown: { near: number; far: number } | undefined,
): { near: number; far: number } | undefined {
  if (!shown) {
    return previous;
  }
  const step = (x: number, round: (x: number) => number) =>
    2 ** (round(Math.log2(x) * 4) / 4);
  const near = step(Math.max(shown.near * 0.8, 1e-3), Math.floor);
  const far = step(shown.far * 1.25, Math.ceil);
  if (!previous) {
    return { near, far };
  }
  const slack = 2 ** 0.375;
  return {
    near:
      near < previous.near || near > previous.near * slack
        ? near
        : previous.near,
    far: far > previous.far || far < previous.far / slack ? far : previous.far,
  };
}

/**
 * Fits the cascades for a camera and the sun (`sun`, unit, toward it,
 * Earth-fixed). `height` is the camera's height above the ground, m: the
 * shadows reach 20 times as far (at least 200 m, at most 150 km), so a
 * street-level camera gets fine cascades and a mountain view long ones.
 * `shown`, the depth the view shows (`shadowRange`), narrows that to it.
 * Splits blend logarithmic and uniform (Zhang et al.'s practical scheme).
 */
export function fitShadowCascades(
  out: ShadowCascades,
  camera: Camera,
  aspect: number,
  sun: ArrayLike<number>,
  height: number,
  shown?: { near: number; far: number },
): void {
  const longest = Math.min(Math.max(20 * height, 200), 150_000);
  const far = Math.min(shown?.far ?? longest, longest);
  const near = Math.min(Math.max(camera.near, 1, shown?.near ?? 0), far / 4);
  out.far = far;
  out.fadeStart = far * 0.85;
  const lambda = 0.9;
  // The farthest corner's tangents: past the centered ones by the
  // principal point's offset (`Camera.lens`; centered, exactly them). Its
  // offsets across the view where it starts (0 through one eye point; an
  // orthographic's half extents, past center by its offset).
  const lens = camera.lens(aspect, scratchLens);
  const tanX = (1 + Math.abs(lens.shiftX)) * lens.tanX;
  const tanY = (1 + Math.abs(lens.shiftY)) * lens.tanY;
  const spanX = Math.abs(lens.spanX) + Math.abs(lens.offsetX);
  const spanY = Math.abs(lens.spanY) + Math.abs(lens.offsetY);
  // The light's axes: z toward the sun, x and y across it.
  const lz = [sun[0]!, sun[1]!, sun[2]!];
  const reference = Math.abs(lz[2]!) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const lx = normalize(cross(reference, lz));
  const ly = cross(lz, lx);
  const f = camera.direction;
  const position = camera.position;
  let previous = near;
  let before = 0;
  for (let c = 0; c < SHADOW_CASCADES; c++) {
    const i = (c + 1) / SHADOW_CASCADES;
    const split =
      lambda * near * Math.pow(far / near, i) +
      (1 - lambda) * (near + (far - near) * i);
    out.splits[c] = split;
    // The slice's bounding sphere: centered on the view axis where the
    // farthest corners of both ends are equally far (rotation invariant).
    // It reaches back over the last tenth of the cascade before, where
    // receivers blend the two (opaque.wgsl `sunShadow`).
    // The first reaches back to the near plane where that is behind the
    // camera (an orthographic's may be): the splits' logarithm needs a
    // positive start, but what is drawn from the near plane on receives.
    const d0 =
      c === 0
        ? lens.near < 0
          ? lens.near
          : previous
        : previous - 0.1 * (previous - before);
    const d1 = split;
    // The corner's squared distance from the axis at distance d:
    // at most d²k0 + 2|d|·k1 + k2 (k1 and k2 are 0 through one eye point;
    // |d| keeps it a bound where a slice starts behind the camera).
    const k0 = tanX * tanX + tanY * tanY;
    const k1 = tanX * spanX + tanY * spanY;
    const k2 = spanX * spanX + spanY * spanY;
    // Center at distance t along the view: |t − d0|² + L(d0)² = |d1 − t|² +
    // L(d1)², clamped to the far end's (a wide view's slice is tallest there).
    let t =
      (d1 * d1 * (1 + k0) +
        2 * Math.abs(d1) * k1 +
        k2 -
        (d0 * d0 * (1 + k0) + 2 * Math.abs(d0) * k1 + k2)) /
      (2 * (d1 - d0));
    t = Math.min(t, d1);
    let radius = Math.sqrt(
      (d1 - t) * (d1 - t) + d1 * d1 * k0 + 2 * Math.abs(d1) * k1 + k2,
    );
    // Quantized, so the sphere (and the texel size) doesn't wobble.
    radius = Math.ceil(radius * 16) / 16;
    before = c === 0 ? 0 : previous;
    previous = split;
    const center = [f[0]! * t, f[1]! * t, f[2]! * t];
    // Snap the center to the texel grid in absolute (Earth-fixed) light
    // coordinates: the grid stays on the ground as the camera moves.
    const texel = (2 * radius) / SHADOW_SIZE;
    out.texels[c] = texel;
    const cx =
      snap(dot(center, lx) + dot(position, lx), texel) - dot(position, lx);
    const cy =
      snap(dot(center, ly) + dot(position, ly), texel) - dot(position, ly);
    const cz = dot(center, lz);
    // Depth: from the sphere's far side (away from the sun) to well past
    // its near side toward the sun, where casters outside the view are
    // (mountains tens of kilometers away at a low sun). Reverse-Z: nearest
    // to the sun is 1.
    const behind = cz - radius;
    const reach = cz + radius + Math.max(30_000, 2 * radius);
    out.tops[c] = cz + radius;
    const m = out.matrices;
    const o = c * 16;
    const sx = 1 / radius;
    const sz = 1 / (reach - behind);
    // Column-major: clip = M · (p, 1).
    m[o] = lx[0]! * sx;
    m[o + 1] = ly[0]! * sx;
    m[o + 2] = lz[0]! * sz;
    m[o + 3] = 0;
    m[o + 4] = lx[1]! * sx;
    m[o + 5] = ly[1]! * sx;
    m[o + 6] = lz[1]! * sz;
    m[o + 7] = 0;
    m[o + 8] = lx[2]! * sx;
    m[o + 9] = ly[2]! * sx;
    m[o + 10] = lz[2]! * sz;
    m[o + 11] = 0;
    m[o + 12] = -cx * sx;
    m[o + 13] = -cy * sx;
    m[o + 14] = -behind * sz;
    m[o + 15] = 1;
    // Culling: the box's four sides and its far side (away from the sun);
    // toward the sun the depth range bounds it.
    const p = out.planes[c]!;
    setPlane(p, 0, lx, -(cx - radius));
    setPlane(p, 1, [-lx[0]!, -lx[1]!, -lx[2]!], cx + radius);
    setPlane(p, 2, ly, -(cy - radius));
    setPlane(p, 3, [-ly[0]!, -ly[1]!, -ly[2]!], cy + radius);
    setPlane(p, 4, lz, -behind);
  }
}

/**
 * How far toward the light casters may stand past a cascade's sphere, m. A
 * guard against loose volumes (a region's height range, a tileset's root),
 * not a shadow length: the receivers' rectangle (`Budgeted`) says what can
 * shadow the view, and bounds it by each tile's own height.
 */
const CASTER_CEILING = 50_000;
const scratchLens = newLens();
/**
 * Where selection looks for shadow casters (`SelectionView.casterPlanes`):
 * each fitted cascade's box in `position`'s coordinates, (nx, ny, nz, d)
 * with inward normals, `CASTER_PLANES` per box. A box's four sides and its
 * far side are the cull's; toward the light, where the cull has no plane
 * (the depth range bounds it, tens of kilometers), the box ends
 * `CASTER_CEILING` past its sphere. Selection narrows these to the light-space
 * rectangle around what the view draws.
 */
export function casterPlanes(
  cascades: ShadowCascades,
  position: ArrayLike<number>,
): Float64Array {
  const reach = CASTER_CEILING;
  const out = new Float64Array(SHADOW_CASCADES * CASTER_PLANES * 4);
  for (let c = 0; c < SHADOW_CASCADES; c++) {
    const p = cascades.planes[c]!;
    const o = c * CASTER_PLANES * 4;
    out.set(p, o);
    // Plane 4's normal is toward the light: this one faces it.
    out[o + 20] = -p[16]!;
    out[o + 21] = -p[17]!;
    out[o + 22] = -p[18]!;
    out[o + 23] = cascades.tops[c]! + reach;
    for (let k = 0; k < CASTER_PLANES; k++) {
      const q = o + k * 4;
      out[q + 3] =
        out[q + 3]! -
        (out[q]! * position[0]! +
          out[q + 1]! * position[1]! +
          out[q + 2]! * position[2]!);
    }
  }
  return out;
}

function setPlane(
  out: Float32Array,
  index: number,
  normal: number[],
  w: number,
): void {
  out[index * 4] = normal[0]!;
  out[index * 4 + 1] = normal[1]!;
  out[index * 4 + 2] = normal[2]!;
  out[index * 4 + 3] = w;
}

function snap(x: number, step: number): number {
  return Math.round(x / step) * step;
}

function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
}

function cross(a: number[], b: number[]): number[] {
  return [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
}

function normalize(a: number[]): number[] {
  const l = Math.hypot(a[0]!, a[1]!, a[2]!);
  return [a[0]! / l, a[1]! / l, a[2]! / l];
}

/**
 * Writes a view's `Shadows` uniform (surface.slang); `enabled` false: none.
 * It also says whether the ambient-occlusion buffer holds the view's,
 * whether the cascades follow the Moon (at night) rather than the sun, and
 * how far along which normal a receiver is pushed and whether skirts cast
 * (`tune`, shadowTuning.ts `shadowTuneRow`: texels, 0 geometric or 1 drawn,
 * 1 when the cascades leave skirts out).
 */
export function writeShadows(
  out: Float32Array,
  offsetFloats: number,
  cascades: ShadowCascades,
  forward: ArrayLike<number>,
  enabled: boolean,
  ambientOcclusion: boolean,
  moonlight = false,
  tune: readonly [number, number, number] = shadowTuneRow(undefined),
): void {
  const o = offsetFloats;
  out.set(cascades.matrices, o);
  out.set(cascades.splits, o + 64);
  out.set(cascades.texels, o + 68);
  out[o + 72] = forward[0]!;
  out[o + 73] = forward[1]!;
  out[o + 74] = forward[2]!;
  out[o + 75] = enabled ? 1 : 0;
  out[o + 76] = cascades.fadeStart;
  out[o + 77] = cascades.far;
  out[o + 78] = ambientOcclusion ? 1 : 0;
  out[o + 79] = moonlight ? 1 : 0;
  out[o + 80] = tune[0];
  out[o + 81] = tune[1];
  out[o + 82] = tune[2];
  out[o + 83] = 0;
}
