// How CS-1938's glyph spike places a glyph on screen: a 3 × 3 homography
// from em (y up) to pixels (y down), one per glyph (common.wgsl `Instance`).
// Flat labels are a scale and a translation; a tilted label's quality case
// is an affine map (what a pixel sees of a label under perspective, without
// the depth change across it); the timed perspective scene is labels lying
// on a ground plane seen by a pinhole camera, tilted toward the horizon.
// Throwaway code under spikes/.

import type { Vec2 } from "./font.ts";

/** Row-major: pixels = (H[0..2] · e, H[3..5] · e) / (H[6..8] · e), e = (x, y, 1). */
export type Homography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** A flat glyph: em size `size` pixels, pen at (x, y) on the baseline. */
export function flat(x: number, y: number, size: number): Homography {
  return [size, 0, x, 0, -size, y, 0, 0, 1];
}

/** An affine glyph: pixel = pen + (a ex + b ey, c ex + d ey). */
export function affine(
  x: number,
  y: number,
  linear: readonly [number, number, number, number],
): Homography {
  const [a, b, c, d] = linear;
  return [a, b, x, c, d, y, 0, 0, 1];
}

export function multiply(m: Homography, n: Homography): Homography {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(
        m[3 * r]! * n[c]! +
          m[3 * r + 1]! * n[3 + c]! +
          m[3 * r + 2]! * n[6 + c]!,
      );
    }
  }
  return out as unknown as Homography;
}

export function apply(h: Homography, e: Vec2): Vec2 {
  const w = h[6] * e[0] + h[7] * e[1] + h[8];
  return [
    (h[0] * e[0] + h[1] * e[1] + h[2]) / w,
    (h[3] * e[0] + h[4] * e[1] + h[5]) / w,
  ];
}

/**
 * The most an edge of a glyph's box moves out, em (common.wgsl
 * `MAX_GROW_EM`): a glyph seen nearly edge-on would otherwise grow without
 * bound. The spike's scenes reach about 8 em.
 */
export const MAX_GROW_EM = 16;

/**
 * The vertex shader's dilation (common.wgsl `vs`), in float64: the corner
 * `e` of a glyph's box moved out (`side` ±1 per axis) so each edge moves
 * `reach` pixels on screen, by the inverse of the Jacobian at the corner,
 * and at most `MAX_GROW_EM` em.
 */
export function dilate(
  h: Homography,
  e: Vec2,
  side: Vec2,
  reach: number,
): Vec2 {
  const w = h[6] * e[0] + h[7] * e[1] + h[8];
  const p = apply(h, e);
  const jx = [(h[0] - p[0] * h[6]) / w, (h[1] - p[0] * h[7]) / w];
  const jy = [(h[3] - p[1] * h[6]) / w, (h[4] - p[1] * h[7]) / w];
  const det = Math.abs(jx[0]! * jy[1]! - jx[1]! * jy[0]!);
  return [
    e[0] +
      side[0] *
        Math.min((reach * Math.hypot(jy[1]!, jx[1]!)) / det, MAX_GROW_EM),
    e[1] +
      side[1] *
        Math.min((reach * Math.hypot(jy[0]!, jx[0]!)) / det, MAX_GROW_EM),
  ];
}

/**
 * A ground plane seen by a pinhole camera one unit above it, pitched down
 * by `pitch` radians, with a vertical field of view `fov` radians, on a
 * `width` × `height` view. Plane coordinates (u, v): u to the right, v away
 * from the camera. A label lies flat on it, reading upright toward the
 * camera, so its glyphs shrink and foreshorten toward the horizon.
 */
export interface Ground {
  readonly width: number;
  readonly height: number;
  /** Plane (u, v, 1) to pixels. */
  readonly plane: Homography;
  /** Pixels per unit of focal length. */
  readonly focal: number;
  readonly pitch: number;
}

export function ground(
  width: number,
  height: number,
  pitch: number,
  fov: number,
): Ground {
  const focal = height / 2 / Math.tan(fov / 2);
  const cx = width / 2;
  const cy = height / 2;
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  // Camera depth z = v cos + sin, height above the axis y = v sin - cos.
  return {
    width,
    height,
    focal,
    pitch,
    plane: [
      focal,
      cx * c,
      cx * s,
      0,
      cy * c - focal * s,
      cy * s + focal * c,
      0,
      c,
      s,
    ],
  };
}

/** Plane units per em for glyphs `size` pixels wide at the view's center. */
export function unitsPerEm(g: Ground, size: number): number {
  return size / (g.focal * Math.sin(g.pitch));
}

/** A glyph on the plane: em (scaled by `units`) at the pen (u, v). */
export function onGround(
  g: Ground,
  u: number,
  v: number,
  units: number,
): Homography {
  return multiply(g.plane, [units, 0, u, 0, units, v, 0, 0, 1]);
}

/** Where on the plane a pixel looks, and its scale against the view's center. */
export function groundAt(
  g: Ground,
  x: number,
  y: number,
): { u: number; v: number; scale: number } {
  // The ray's angle below the horizon.
  const below = g.pitch + Math.atan((y - g.height / 2) / g.focal);
  const v = 1 / Math.tan(below);
  const depth = v * Math.cos(g.pitch) + Math.sin(g.pitch);
  return {
    u: ((x - g.width / 2) * depth) / g.focal,
    v,
    scale: 1 / (depth * Math.sin(g.pitch)),
  };
}

/** The screen row at which the plane's scale against the center is `scale`. */
export function rowAtScale(g: Ground, scale: number): number {
  // depth = 1 / (scale sin): solve v cos + sin = depth for v, then the angle.
  const depth = 1 / (scale * Math.sin(g.pitch));
  const v = (depth - Math.sin(g.pitch)) / Math.cos(g.pitch);
  return g.height / 2 + g.focal * Math.tan(Math.atan(1 / v) - g.pitch);
}
