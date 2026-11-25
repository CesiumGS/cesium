import { cross, normalize } from "../csg/viewMath.ts";
import { MIN_EDGE, type V3 } from "./mesh.ts";

/**
 * The column-major matrix that lays the unit cube (`createBox`) along an
 * edge from `a` to `b` as a bar `thickness` m across, or undefined for a
 * degenerate edge, which has no direction to lay it along.
 */
export function barMatrix(
  a: V3,
  b: V3,
  thickness: number,
): number[] | undefined {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  if (!(len >= MIN_EDGE)) {
    return undefined;
  }
  const x: V3 = [d[0] / len, d[1] / len, d[2] / len];
  const helper: V3 = Math.abs(x[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const y = normalize(cross(helper, x));
  const z = cross(x, y);
  const t = thickness;
  return [
    ...[x[0] * len, x[1] * len, x[2] * len, 0],
    ...[y[0] * t, y[1] * t, y[2] * t, 0],
    ...[z[0] * t, z[1] * t, z[2] * t, 0],
    ...[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 1],
  ];
}

/** A marker cube `size` m across at `p`, column-major. */
export function markerMatrix(p: V3, size: number): number[] {
  return [size, 0, 0, 0, 0, size, 0, 0, 0, 0, size, 0, p[0], p[1], p[2], 1];
}
