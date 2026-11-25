// CS-577's subdivision models: quad control meshes made here, so both routes
// convert the same cages and nothing downloaded is needed. Lengths are
// meters. Faces run counterclockwise seen from outside, and a face's
// parameters are OpenSubdiv's: corner 0 at (u, v) = (0, 0), u toward corner 1,
// v toward corner 3.

/** A Catmull-Clark control mesh of quads. */
export interface ControlMesh {
  readonly name: string;
  /** What the cage tests, in a few words. */
  readonly note: string;
  /** 3 per vertex, m. */
  readonly positions: Float64Array;
  /** 4 per face, counterclockwise from outside. */
  readonly indices: Int32Array;
}

/** Collects welded vertices (equal to 1e-9 m) and quads. */
class Welder {
  private readonly keys = new Map<string, number>();
  readonly positions: number[] = [];
  readonly indices: number[] = [];

  vertex(p: readonly [number, number, number]): number {
    const key = p.map((x) => Math.round(x * 1e9)).join(",");
    let index = this.keys.get(key);
    if (index === undefined) {
      index = this.positions.length / 3;
      this.keys.set(key, index);
      this.positions.push(p[0], p[1], p[2]);
    }
    return index;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, d);
  }

  mesh(name: string, note: string): ControlMesh {
    return {
      name,
      note,
      positions: Float64Array.from(this.positions),
      indices: Int32Array.from(this.indices),
    };
  }
}

type Vec3 = [number, number, number];

/** A box of side 1 m whose faces are each `n × n` quads: 8 corners of valence 3, the rest regular. */
export function box(n: number): ControlMesh {
  const w = new Welder();
  // Each face: a corner, then u and v edges whose cross product points out.
  const sides: [Vec3, Vec3, Vec3][] = [
    [
      [-0.5, -0.5, 0.5],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0.5, -0.5, -0.5],
      [-1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0.5, -0.5, 0.5],
      [0, 0, -1],
      [0, 1, 0],
    ],
    [
      [-0.5, -0.5, -0.5],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [-0.5, 0.5, 0.5],
      [1, 0, 0],
      [0, 0, -1],
    ],
    [
      [-0.5, -0.5, -0.5],
      [1, 0, 0],
      [0, 0, 1],
    ],
  ];
  for (const [o, du, dv] of sides) {
    const at = (i: number, j: number) =>
      w.vertex([
        o[0] + (du[0] * i + dv[0] * j) / n,
        o[1] + (du[1] * i + dv[1] * j) / n,
        o[2] + (du[2] * i + dv[2] * j) / n,
      ]);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        w.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
  }
  return w.mesh(
    n === 1 ? "cube" : `box ${n}`,
    n === 1
      ? "every vertex extraordinary (valence 3)"
      : `${6 * n * n} faces, 8 corners of valence 3, the rest regular`,
  );
}

/** A torus of `around × tube` quads, major radius 1 m, minor 0.4 m: every vertex regular. */
export function torus(around: number, tube: number): ControlMesh {
  const w = new Welder();
  const at = (i: number, j: number) => {
    const u = (2 * Math.PI * (i % around)) / around;
    const v = (2 * Math.PI * (j % tube)) / tube;
    const r = 1 + 0.4 * Math.cos(v);
    return w.vertex([r * Math.cos(u), r * Math.sin(u), 0.4 * Math.sin(v)]);
  };
  for (let j = 0; j < tube; j++) {
    for (let i = 0; i < around; i++) {
      w.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
    }
  }
  return w.mesh(
    `torus ${around}×${tube}`,
    "every vertex regular: exact patches only",
  );
}

/** An open `n × n` heightfield over 2 m × 2 m: boundary edges and four corners (sharp, as USD's edgeAndCorner). */
export function sheet(n: number): ControlMesh {
  const w = new Welder();
  const at = (i: number, j: number) => {
    const x = -1 + (2 * i) / n;
    const y = -1 + (2 * j) / n;
    return w.vertex([x, y, 0.25 * Math.sin(2 * x) * Math.cos(1.5 * y)]);
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      w.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
    }
  }
  return w.mesh(`sheet ${n}`, "boundary edges and sharp corners, all regular");
}

/**
 * A geodesic sphere (an icosahedron, each face cut into `frequency²`
 * triangles, radius 1 m) with each triangle split into three quads, as one
 * Catmull-Clark step splits a triangle mesh: vertices of valence 5 and 6
 * (the triangles' corners) and 3 (their centers), so most faces touch an
 * extraordinary vertex.
 */
export function geodesic(frequency: number): ControlMesh {
  const t = (1 + Math.sqrt(5)) / 2;
  const ico: Vec3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ];
  const faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const unit = (p: Vec3): Vec3 => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const lerp3 = (a: Vec3, b: Vec3, c: Vec3, i: number, j: number): Vec3 => {
    const k = frequency - i - j;
    return unit([
      (a[0] * k + b[0] * i + c[0] * j) / frequency,
      (a[1] * k + b[1] * i + c[1] * j) / frequency,
      (a[2] * k + b[2] * i + c[2] * j) / frequency,
    ]);
  };
  const triangles: [Vec3, Vec3, Vec3][] = [];
  for (const [ia, ib, ic] of faces) {
    const a = ico[ia!]!;
    const b = ico[ib!]!;
    const c = ico[ic!]!;
    for (let j = 0; j < frequency; j++) {
      for (let i = 0; i + j < frequency; i++) {
        triangles.push([
          lerp3(a, b, c, i, j),
          lerp3(a, b, c, i + 1, j),
          lerp3(a, b, c, i, j + 1),
        ]);
        if (i + j + 1 < frequency) {
          triangles.push([
            lerp3(a, b, c, i + 1, j),
            lerp3(a, b, c, i + 1, j + 1),
            lerp3(a, b, c, i, j + 1),
          ]);
        }
      }
    }
  }
  const w = new Welder();
  const mid = (p: Vec3, q: Vec3): Vec3 => [
    (p[0] + q[0]) / 2,
    (p[1] + q[1]) / 2,
    (p[2] + q[2]) / 2,
  ];
  for (const [a, b, c] of triangles) {
    const g: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    const va = w.vertex(a);
    const vb = w.vertex(b);
    const vc = w.vertex(c);
    const ab = w.vertex(mid(a, b));
    const bc = w.vertex(mid(b, c));
    const ca = w.vertex(mid(c, a));
    const vg = w.vertex(g);
    w.quad(va, ab, vg, ca);
    w.quad(vb, bc, vg, ab);
    w.quad(vc, ca, vg, bc);
  }
  return w.mesh(
    `geodesic ${frequency}`,
    "valences 3, 5 and 6: most faces touch an extraordinary vertex",
  );
}

/** The models both routes convert, small to large. */
export function models(): ControlMesh[] {
  return [
    box(1),
    torus(32, 16),
    sheet(16),
    box(8),
    geodesic(4),
    box(64),
    geodesic(16),
  ];
}
