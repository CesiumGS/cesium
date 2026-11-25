import type { MeshData } from "@cesium/next";
import { faceNormal, type EditMesh, type Topology } from "./mesh.ts";

/**
 * The mesh as the engine takes it (`MeshData`): its faces flat-shaded, as
 * triangle fans with corners of their own, each face a feature (its index
 * in the whole mesh, so a pick names the same face whichever draw holds
 * it); and its edges as a line list. Either for any subset of the faces and
 * edges, so a drag can rebuild only what moves (`splitFor`).
 */

/** Bytes a `MeshData` hands the engine: its streams and its indices. */
export function meshBytes(data: MeshData): number {
  return (
    data.positions.byteLength +
    (data.normals?.byteLength ?? 0) +
    (data.featureIds?.byteLength ?? 0) +
    data.indices.byteLength
  );
}

/** These faces (all by default), flat, one feature each. */
export function facesData(
  mesh: EditMesh,
  faces: readonly number[] = mesh.faces.map((_, f) => f),
  /** m along each face's normal, for a highlight laid just over the face. */
  lift = 0,
): MeshData {
  let corners = 0;
  let triangles = 0;
  for (const f of faces) {
    const n = mesh.faces[f]!.length;
    corners += n;
    triangles += n - 2;
  }
  const positions = new Float32Array(corners * 3);
  const normals = new Float32Array(corners * 3);
  const featureIds = new Uint32Array(corners);
  const indices = new Uint32Array(triangles * 3);
  let c = 0;
  let t = 0;
  for (const f of faces) {
    const face = mesh.faces[f]!;
    const normal = faceNormal(mesh, f);
    const first = c;
    for (const v of face) {
      for (let k = 0; k < 3; k++) {
        positions[c * 3 + k] = mesh.positions[v * 3 + k]! + normal[k]! * lift;
        normals[c * 3 + k] = normal[k]!;
      }
      featureIds[c] = f;
      c++;
    }
    for (let i = 1; i + 1 < face.length; i++) {
      indices[t++] = first;
      indices[t++] = first + i;
      indices[t++] = first + i + 1;
    }
  }
  return {
    positions,
    normals,
    featureIds,
    featureCount: Math.max(1, mesh.faces.length),
    indices,
  };
}

/** These edges (all by default) as a line list. */
export function edgesData(
  mesh: EditMesh,
  topology: Topology,
  edges: readonly number[] = topology.edges.map((_, e) => e),
): MeshData {
  const positions = new Float32Array(edges.length * 6);
  const indices = new Uint32Array(edges.length * 2);
  edges.forEach((e, i) => {
    const [a, b] = topology.edges[e]!;
    for (let k = 0; k < 3; k++) {
      positions[i * 6 + k] = mesh.positions[a * 3 + k]!;
      positions[i * 6 + 3 + k] = mesh.positions[b * 3 + k]!;
    }
    indices[i * 2] = i * 2;
    indices[i * 2 + 1] = i * 2 + 1;
  });
  return { positions, indices, topology: "line-list" };
}

/** What a drag rebuilds each tick and what it leaves alone. */
export interface Split {
  /** Faces with a corner that moves, and the rest. */
  liveFaces: number[];
  staticFaces: number[];
  /** Edges with an end that moves, and the rest. */
  liveEdges: number[];
  staticEdges: number[];
}

/** The split for a drag of these vertices. */
export function splitFor(
  mesh: EditMesh,
  topology: Topology,
  moved: Iterable<number>,
): Split {
  const movedSet = new Set(moved);
  const live = new Set<number>();
  for (const v of movedSet) {
    for (const f of topology.vertexFaces[v]!) {
      live.add(f);
    }
  }
  const liveFaces: number[] = [];
  const staticFaces: number[] = [];
  mesh.faces.forEach((_, f) => (live.has(f) ? liveFaces : staticFaces).push(f));
  const liveEdges: number[] = [];
  const staticEdges: number[] = [];
  topology.edges.forEach(([a, b], e) =>
    (movedSet.has(a) || movedSet.has(b) ? liveEdges : staticEdges).push(e),
  );
  return { liveFaces, staticFaces, liveEdges, staticEdges };
}
