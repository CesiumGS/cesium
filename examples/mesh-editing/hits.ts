import {
  closestOnLine,
  distanceToSegment,
  mad,
  project,
  rayAt,
  sub,
  length,
  normalize,
  type Ray,
  type Rig,
} from "../csg/viewMath.ts";
import {
  MIN_EDGE,
  vertexAt,
  vertexCount,
  type EditMesh,
  type ElementKind,
  type MeshElement,
  type Topology,
  type V3,
} from "./mesh.ts";

/**
 * What is under a pixel, tested on the page's own mesh rather than asked of
 * the engine: the engine's pick names a feature (here a face) a few ticks
 * later, while hover has to follow the pointer and a vertex or an edge isn't
 * a feature. A face is the nearest one the pixel's ray meets; a vertex or an
 * edge is the nearest within a few pixels that nothing hides.
 */

/** How near the pointer a vertex or an edge must be, pixels. */
export const VERTEX_PIXELS = 12;
export const EDGE_PIXELS = 8;

export interface RayHit {
  face: number;
  /** Along the ray, m. */
  t: number;
  point: V3;
}

/** Where a ray meets triangle a-b-c (`t`), either side, or undefined (Möller and Trumbore). */
function rayTriangle(
  ray: Ray,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  c: ArrayLike<number>,
): number | undefined {
  const e1x = b[0]! - a[0]!;
  const e1y = b[1]! - a[1]!;
  const e1z = b[2]! - a[2]!;
  const e2x = c[0]! - a[0]!;
  const e2y = c[1]! - a[1]!;
  const e2z = c[2]! - a[2]!;
  const [dx, dy, dz] = ray.direction;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) {
    return undefined;
  }
  const inv = 1 / det;
  const tx = ray.origin[0] - a[0]!;
  const ty = ray.origin[1] - a[1]!;
  const tz = ray.origin[2] - a[2]!;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) {
    return undefined;
  }
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) {
    return undefined;
  }
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 ? t : undefined;
}

/** The nearest face a ray meets, its faces drawn as fans as the engine draws them. */
export function raycast(mesh: EditMesh, ray: Ray): RayHit | undefined {
  let best: { face: number; t: number } | undefined;
  const p = mesh.positions;
  mesh.faces.forEach((face, f) => {
    const a = p.subarray(face[0]! * 3, face[0]! * 3 + 3);
    for (let i = 1; i + 1 < face.length; i++) {
      const b = p.subarray(face[i]! * 3, face[i]! * 3 + 3);
      const c = p.subarray(face[i + 1]! * 3, face[i + 1]! * 3 + 3);
      const t = rayTriangle(ray, a, b, c);
      if (t !== undefined && (!best || t < best.t)) {
        best = { face: f, t };
      }
    }
  });
  return best && { ...best, point: mad(ray.origin, ray.direction, best.t) };
}

/** Whether nothing of the mesh hides a point on it from the camera. */
export function visible(mesh: EditMesh, rig: Rig, point: V3): boolean {
  const to = sub(point, rig.eye);
  const distance = length(to);
  if (distance < 1e-9) {
    return true;
  }
  const hit = raycast(mesh, { origin: rig.eye, direction: normalize(to) });
  return !hit || hit.t >= distance * (1 - 1e-4) - 1e-5;
}

/** The element of `kind` under a pixel, or undefined. */
export function hitTest(
  mesh: EditMesh,
  topology: Topology,
  rig: Rig,
  x: number,
  y: number,
  kind: ElementKind,
): MeshElement | undefined {
  const ray = rayAt(rig, x, y);
  if (kind === "face") {
    const hit = raycast(mesh, ray);
    return hit && { kind, index: hit.face };
  }
  if (kind === "vertex") {
    const near: Array<{ index: number; d: number }> = [];
    for (let v = 0; v < vertexCount(mesh); v++) {
      const px = project(rig, vertexAt(mesh, v));
      const d = px ? Math.hypot(px.x - x, px.y - y) : Infinity;
      if (d <= VERTEX_PIXELS) {
        near.push({ index: v, d });
      }
    }
    near.sort((a, b) => a.d - b.d);
    const found = near.find((c) => visible(mesh, rig, vertexAt(mesh, c.index)));
    return found && { kind, index: found.index };
  }
  const near: Array<{ index: number; d: number; point: V3 }> = [];
  topology.edges.forEach(([a, b], e) => {
    const pa = vertexAt(mesh, a);
    const pb = vertexAt(mesh, b);
    const qa = project(rig, pa);
    const qb = project(rig, pb);
    if (!qa || !qb) {
      return;
    }
    const d = distanceToSegment(x, y, qa, qb);
    if (d > EDGE_PIXELS) {
      return;
    }
    const along = sub(pb, pa);
    const span = length(along);
    if (!(span >= MIN_EDGE)) {
      // Degenerate: no direction to grab along. Its vertices still are.
      return;
    }
    const axis = normalize(along);
    const s = closestOnLine(pa, axis, ray) ?? span / 2;
    near.push({
      index: e,
      d,
      point: mad(pa, axis, Math.max(0, Math.min(span, s))),
    });
  });
  near.sort((a, b) => a.d - b.d);
  const found = near.find((c) => visible(mesh, rig, c.point));
  return found && { kind, index: found.index };
}
