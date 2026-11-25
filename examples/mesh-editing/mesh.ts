/**
 * The sample's mesh as plain data, apart from the engine: vertices in
 * meters (east, north and up at the site, float64) and polygon faces, each
 * a list of vertex indices counterclockwise seen from outside. Edges are
 * derived. Editing only moves vertices; the faces never change.
 */
export type V3 = [number, number, number];

export interface EditMesh {
  /** x, y, z per vertex, m. */
  positions: Float64Array;
  /** Each face's vertices, counterclockwise from outside. */
  faces: ReadonlyArray<readonly number[]>;
}

/** What a mode picks and moves. */
export type ElementKind = "vertex" | "edge" | "face";

/** A vertex by index, an edge by its index in `Topology.edges`, a face by index. */
export interface MeshElement {
  kind: ElementKind;
  index: number;
}

/** The mesh's edges and which faces meet at each edge and vertex. */
export interface Topology {
  /** Each edge's two vertices, the lower index first. */
  edges: ReadonlyArray<readonly [number, number]>;
  /** The faces each edge borders (one on an open boundary, two inside). */
  edgeFaces: ReadonlyArray<readonly number[]>;
  /** The faces each vertex is a corner of. */
  vertexFaces: ReadonlyArray<readonly number[]>;
  /** The edges each face is bounded by, in order around it. */
  faceEdges: ReadonlyArray<readonly number[]>;
}

/**
 * Edges shorter than this, m, are degenerate (a drag put both ends on one
 * spot): no highlight bar, and no hit, since they have no direction.
 */
export const MIN_EDGE = 1e-6;

export const vertexCount = (mesh: EditMesh): number =>
  mesh.positions.length / 3;

export const vertexAt = (mesh: EditMesh, v: number): V3 => [
  mesh.positions[v * 3]!,
  mesh.positions[v * 3 + 1]!,
  mesh.positions[v * 3 + 2]!,
];

export function topologyOf(mesh: EditMesh): Topology {
  const edges: Array<[number, number]> = [];
  const edgeFaces: number[][] = [];
  const faceEdges: number[][] = [];
  const vertexFaces: number[][] = Array.from(
    { length: vertexCount(mesh) },
    () => [],
  );
  const byKey = new Map<number, number>();
  const n = vertexCount(mesh);
  mesh.faces.forEach((face, f) => {
    const around: number[] = [];
    face.forEach((a, i) => {
      vertexFaces[a]!.push(f);
      const b = face[(i + 1) % face.length]!;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const key = lo * n + hi;
      let e = byKey.get(key);
      if (e === undefined) {
        e = edges.length;
        byKey.set(key, e);
        edges.push([lo, hi]);
        edgeFaces.push([]);
      }
      edgeFaces[e]!.push(f);
      around.push(e);
    });
    faceEdges.push(around);
  });
  return { edges, edgeFaces, vertexFaces, faceEdges };
}

/** A face's unit normal (Newell's method, so a quad that isn't planar still gets a fair one). */
export function faceNormal(mesh: EditMesh, f: number): V3 {
  const face = mesh.faces[f]!;
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < face.length; i++) {
    const a = vertexAt(mesh, face[i]!);
    const b = vertexAt(mesh, face[(i + 1) % face.length]!);
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(x, y, z);
  return l > 0 ? [x / l, y / l, z / l] : [0, 0, 1];
}

export function faceCenter(mesh: EditMesh, f: number): V3 {
  const face = mesh.faces[f]!;
  const c: V3 = [0, 0, 0];
  for (const v of face) {
    const p = vertexAt(mesh, v);
    c[0] += p[0] / face.length;
    c[1] += p[1] / face.length;
    c[2] += p[2] / face.length;
  }
  return c;
}

/** The vertices an element moves. */
export function elementVertices(
  mesh: EditMesh,
  topology: Topology,
  element: MeshElement,
): number[] {
  switch (element.kind) {
    case "vertex":
      return [element.index];
    case "edge":
      return [...topology.edges[element.index]!];
    case "face":
      return [...mesh.faces[element.index]!];
  }
}

/** The faces an element touches: a face's own, or those around a vertex or an edge. */
export function elementFaces(
  topology: Topology,
  element: MeshElement,
): readonly number[] {
  switch (element.kind) {
    case "vertex":
      return topology.vertexFaces[element.index]!;
    case "edge":
      return topology.edgeFaces[element.index]!;
    case "face":
      return [element.index];
  }
}

/** An element's normal: a face's own, or the mean of the faces' around a vertex or an edge. */
export function elementNormal(
  mesh: EditMesh,
  topology: Topology,
  element: MeshElement,
): V3 {
  const sum: V3 = [0, 0, 0];
  for (const f of elementFaces(topology, element)) {
    const n = faceNormal(mesh, f);
    sum[0] += n[0];
    sum[1] += n[1];
    sum[2] += n[2];
  }
  const l = Math.hypot(...sum);
  return l > 1e-9 ? [sum[0] / l, sum[1] / l, sum[2] / l] : [0, 0, 1];
}

/** An element's middle: a vertex itself, an edge's midpoint, a face's center. */
export function elementCenter(
  mesh: EditMesh,
  topology: Topology,
  element: MeshElement,
): V3 {
  const vertices = elementVertices(mesh, topology, element);
  const c: V3 = [0, 0, 0];
  for (const v of vertices) {
    const p = vertexAt(mesh, v);
    c[0] += p[0] / vertices.length;
    c[1] += p[1] / vertices.length;
    c[2] += p[2] / vertices.length;
  }
  return c;
}

/** How many elements of a kind the mesh has. */
export function elementCount(
  mesh: EditMesh,
  topology: Topology,
  kind: ElementKind,
): number {
  return kind === "vertex"
    ? vertexCount(mesh)
    : kind === "edge"
      ? topology.edges.length
      : mesh.faces.length;
}

/** The box around the vertices, m. */
export function boundsOf(mesh: EditMesh): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i++) {
    const k = i % 3;
    min[k] = Math.min(min[k]!, mesh.positions[i]!);
    max[k] = Math.max(max[k]!, mesh.positions[i]!);
  }
  return { min, max };
}

// ------------------------------------------------------------ the makers

/** Welds points that land on one spot, so the box's sides share their edges. */
class Builder {
  private readonly points: number[] = [];
  private readonly index = new Map<string, number>();
  readonly faces: number[][] = [];

  point(p: V3): number {
    const key = p.map((c) => Math.round(c * 1e6)).join(",");
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.points.length / 3;
      this.index.set(key, i);
      this.points.push(...p);
    }
    return i;
  }

  build(): EditMesh {
    return { positions: Float64Array.from(this.points), faces: this.faces };
  }
}

/** A box `size` m on a side, standing on the ground, each side cut `cuts` × `cuts`. */
export function makeBox(size = 2, cuts = 4): EditMesh {
  const b = new Builder();
  const h = size / 2;
  // Each side: its normal's axis and sign, and two in-plane axes whose cross is the normal.
  const sides: Array<[V3, V3, V3]> = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
  for (const [n, u, w] of sides) {
    const at = (i: number, j: number): number => {
      const s = -1 + (2 * i) / cuts;
      const t = -1 + (2 * j) / cuts;
      return b.point([
        h * (n[0] + s * u[0] + t * w[0]),
        h * (n[1] + s * u[1] + t * w[1]),
        h * (n[2] + s * u[2] + t * w[2]) + h,
      ]);
    };
    for (let j = 0; j < cuts; j++) {
      for (let i = 0; i < cuts; i++) {
        b.faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      }
    }
  }
  return b.build();
}

/** A flat plate `size` m across, `cells` × `cells` quads, facing up, `height` m off the ground. */
export function makePlate(size = 4, cells = 16, height = 0.75): EditMesh {
  const b = new Builder();
  const at = (i: number, j: number) =>
    b.point([size * (i / cells - 0.5), size * (j / cells - 0.5), height]);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      b.faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
    }
  }
  return b.build();
}

/** A cylinder of `sides` sides, `radius` and `height` m, cut `rings` times up its side, with a polygon cap at each end. */
export function makeCylinder(
  sides = 24,
  radius = 1,
  height = 2,
  rings = 2,
): EditMesh {
  const b = new Builder();
  const at = (i: number, j: number) => {
    const a = ((i % sides) / sides) * 2 * Math.PI;
    return b.point([
      radius * Math.cos(a),
      radius * Math.sin(a),
      (height * j) / rings,
    ]);
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      b.faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
    }
  }
  const top: number[] = [];
  const bottom: number[] = [];
  for (let i = 0; i < sides; i++) {
    top.push(at(i, rings));
    bottom.push(at(sides - i, 0));
  }
  b.faces.push(top, bottom);
  return b.build();
}

export type ShapeName = "box" | "plate" | "cylinder";

export const SHAPES: Record<ShapeName, { label: string; make(): EditMesh }> = {
  box: { label: "Box, 4 × 4 a side", make: () => makeBox() },
  plate: { label: "Plate, 16 × 16", make: () => makePlate() },
  cylinder: { label: "Cylinder, 24 sides", make: () => makeCylinder() },
};

export const isShapeName = (value: string | undefined): value is ShapeName =>
  value === "box" || value === "plate" || value === "cylinder";
