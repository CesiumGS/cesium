import {
  closestOnLine,
  dot,
  length,
  rayAt,
  rayPlane,
  sub,
  type Rig,
} from "../csg/viewMath.ts";
import { raycast } from "./hits.ts";
import {
  elementCenter,
  type EditMesh,
  type MeshElement,
  type Topology,
  type V3,
} from "./mesh.ts";

/**
 * A drag of some vertices: in the plane facing the camera through the
 * point grabbed, or along the element's normal (Shift). Each step is
 * solved from the start (the pixel and the point grabbed), never from the
 * step before, so switching the axis mid-drag doesn't drift, and the
 * vertices are put at their start plus the offset.
 */
export type DragAxis = "screen" | "normal";

/**
 * Past this |cos| between the pointer's ray and the normal (about 11°
 * apart), a drag along the normal holds still: a pixel there moves the
 * element meters, and looking straight down a face's normal, without end.
 */
export const PARALLEL_LIMIT = 0.98;

export class Drag {
  /** The moved vertices' positions when the drag started, x y z each. */
  readonly start: Float64Array;
  /** The offset of the latest step, m. */
  offset: V3 = [0, 0, 0];

  constructor(
    readonly vertices: readonly number[],
    mesh: EditMesh,
    /** Where the pointer took hold, on the mesh, m. */
    readonly grab: V3,
    /** The element's unit normal there. */
    readonly normal: V3,
    /** The pixel it took hold at. */
    readonly x0: number,
    readonly y0: number,
    /** The longest offset a drag may make, m: a few times the mesh's size. */
    readonly limit = Infinity,
  ) {
    this.start = new Float64Array(vertices.length * 3);
    vertices.forEach((v, i) =>
      this.start.set(mesh.positions.subarray(v * 3, v * 3 + 3), i * 3),
    );
  }

  /**
   * The offset at a pixel, at most `limit` long; undefined, so the drag
   * holds where it is, where the pointer's ray misses the plane or runs
   * (nearly) along the normal.
   */
  offsetAt(rig: Rig, x: number, y: number, axis: DragAxis): V3 | undefined {
    const ray = rayAt(rig, x, y);
    if (axis === "screen") {
      const p = rayPlane(ray, this.grab, rig.forward);
      return p && this.clamp(sub(p, this.grab));
    }
    const from = rayAt(rig, this.x0, this.y0);
    if (
      Math.abs(dot(this.normal, ray.direction)) > PARALLEL_LIMIT ||
      Math.abs(dot(this.normal, from.direction)) > PARALLEL_LIMIT
    ) {
      return undefined;
    }
    const s0 = closestOnLine(this.grab, this.normal, from);
    const s = closestOnLine(this.grab, this.normal, ray);
    if (s0 === undefined || s === undefined) {
      return undefined;
    }
    const d = s - s0;
    return this.clamp([
      this.normal[0] * d,
      this.normal[1] * d,
      this.normal[2] * d,
    ]);
  }

  private clamp(offset: V3): V3 {
    const l = length(offset);
    if (l <= this.limit) {
      return offset;
    }
    const k = this.limit / l;
    return [offset[0] * k, offset[1] * k, offset[2] * k];
  }

  /** Puts the vertices at their start plus `offset`. */
  apply(mesh: EditMesh, offset: V3): void {
    this.offset = offset;
    this.vertices.forEach((v, i) => {
      for (let k = 0; k < 3; k++) {
        mesh.positions[v * 3 + k] = this.start[i * 3 + k]! + offset[k]!;
      }
    });
  }

  /** The moved vertices' positions now, for the undo step. */
  end(mesh: EditMesh): Float64Array {
    const out = new Float64Array(this.vertices.length * 3);
    this.vertices.forEach((v, i) =>
      out.set(mesh.positions.subarray(v * 3, v * 3 + 3), i * 3),
    );
    return out;
  }
}

/**
 * Where a drag takes hold of an element: on a face, where the pixel's ray
 * meets the mesh (so the face moves under the pointer, not under its
 * center); on a vertex or an edge, at its middle.
 */
export function grabPoint(
  mesh: EditMesh,
  topology: Topology,
  rig: Rig,
  element: MeshElement,
  x: number,
  y: number,
): V3 {
  if (element.kind === "face") {
    const hit = raycast(mesh, rayAt(rig, x, y));
    if (hit) {
      return hit.point;
    }
  }
  return elementCenter(mesh, topology, element);
}
