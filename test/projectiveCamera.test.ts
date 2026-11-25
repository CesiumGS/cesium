// The camera record's general projective transform (CS-1117, CS-1122 A):
// constructors from pinhole intrinsics, orthographic extents and an off-axis
// frustum, and every quantity the engine derives from the matrix (level of
// detail, culling, pick rays, depth), each for a perspective, an
// orthographic and an off-axis matrix. Plus a check that no engine code
// branches on a projection kind.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as m4 from "../packages/core/src/math/mat4.ts";
import {
  Camera,
  projectToPixel,
  type CameraRecord,
} from "../packages/core/src/scene/Camera.ts";
import {
  type CameraProjection,
  lensDepth,
  lensDistance,
  lensMeetsAtEye,
  lensOf,
  projectionFromFrustum,
  projectionFromIntrinsics,
  projectionFromMatrix,
  projectionFromOrthographic,
  projectionWithPlanes,
} from "../packages/core/src/scene/projection.ts";
import { alongRay, depthDistance } from "../packages/core/src/scene/pick.ts";
import { selectionLens } from "../packages/core/src/scene/tileSelection.ts";
import { screenSpaceError } from "../packages/core/src/streaming/Stepwise.ts";
import {
  createShadowCascades,
  fitShadowCascades,
} from "../packages/core/src/scene/shadows.ts";

const WIDTH = 400;
const HEIGHT = 300;
const ASPECT = WIDTH / HEIGHT;
const ROOT = { name: "root" };

/** A pinhole: tan of the half field of view 0.5 up, 2/3 across. */
const perspective = projectionFromIntrinsics(
  { width: WIDTH, height: HEIGHT, fx: 300, fy: 300, cx: 200, cy: 150 },
  0.5,
);
/** 80 m × 60 m, from 10 m behind the camera to 1 km ahead. */
const orthographic = projectionFromOrthographic(
  { left: -40, right: 40, bottom: -30, top: 30 },
  -10,
  1000,
);
/** A window on the near plane (0.5 m) off to the right and up: slopes −0.2 to 0.6 across, −0.1 to 0.5 up. */
const offAxis = projectionFromFrustum(
  { left: -0.1, right: 0.3, bottom: -0.05, top: 0.25 },
  0.5,
  2000,
);
const ALL: [string, CameraProjection][] = [
  ["perspective", perspective],
  ["orthographic", orthographic],
  ["off-axis", offAxis],
];

/** A camera away from the origin, looking down −z, with `projection`. */
function cameraWith(projection: CameraProjection): Camera {
  const camera = new Camera();
  camera.position.set([1000, 2000, 3000]);
  camera.version++;
  return camera.setProjection(projection);
}

/** The world point at camera coordinates (x right, y up, s forward). */
function at(camera: Camera, x: number, y: number, s: number): Float64Array {
  return Float64Array.from(
    [0, 1, 2],
    (i) =>
      camera.position[i]! +
      camera.right[i]! * x +
      camera.up[i]! * y +
      camera.direction[i]! * s,
  );
}

/** The depth buffer's value at distance s, straight from the matrix. */
function depthOf(m: Float64Array, s: number): number {
  const out = m4.transformVec4(new Float64Array(4), m, 0, 0, -s, 1);
  return out[2]! / out[3]!;
}

describe("the constructors", () => {
  it("write reversed depth: 1 at the near plane, 0 at the far plane", () => {
    expect(depthOf(perspective.matrix, 0.5)).toBeCloseTo(1, 14);
    expect(depthOf(perspective.matrix, 1e12)).toBeCloseTo(0, 10);
    expect(depthOf(orthographic.matrix, -10)).toBeCloseTo(1, 14);
    expect(depthOf(orthographic.matrix, 1000)).toBeCloseTo(0, 14);
    expect(depthOf(offAxis.matrix, 0.5)).toBeCloseTo(1, 14);
    expect(depthOf(offAxis.matrix, 2000)).toBeCloseTo(0, 14);
  });

  it("a pinhole's matrix is the field of view's, and its infinite far plane is near / depth exactly", () => {
    const camera = new Camera();
    camera.near = 0.5;
    // fov from fy: tan(fovy / 2) = 150 / 300; the larger dimension's.
    camera.fov = 2 * Math.atan(0.5 * ASPECT);
    const fov = camera.projection(m4.mat4(), ASPECT);
    for (let i = 0; i < 16; i++) {
      expect(perspective.matrix[i]).toBeCloseTo(fov[i]!, 14);
    }
    const lens = camera.lens(ASPECT);
    for (const d of [1, 0.25, 1e-3, 1e-7]) {
      expect(lensDistance(lens, d)).toBe(0.5 / d);
    }
  });

  it("an orthographic one maps its extents to the view's edges, off center as given", () => {
    const shifted = projectionFromOrthographic(
      { left: 10, right: 30, bottom: -5, top: 5 },
      0,
      100,
    );
    const left = m4.transformVec4(
      new Float64Array(4),
      shifted.matrix,
      10,
      0,
      -50,
      1,
    );
    const right = m4.transformVec4(
      new Float64Array(4),
      shifted.matrix,
      30,
      5,
      -50,
      1,
    );
    expect(left[0]! / left[3]!).toBeCloseTo(-1, 14);
    expect(right[0]! / right[3]!).toBeCloseTo(1, 14);
    expect(right[1]! / right[3]!).toBeCloseTo(1, 14);
  });

  it("a matrix reads back its near and far planes, and a new pair rewrites only depth", () => {
    for (const [, p] of ALL) {
      const read = projectionFromMatrix(p.matrix);
      expect(read.near).toBeCloseTo(p.near, 9);
      if (p.far === Infinity) {
        expect(read.far).toBe(Infinity);
      } else {
        expect(read.far / p.far).toBeCloseTo(1, 9);
      }
      const moved = projectionWithPlanes(p, p.near + 1, 5000);
      expect(depthOf(moved.matrix, p.near + 1)).toBeCloseTo(1, 12);
      expect(depthOf(moved.matrix, 5000)).toBeCloseTo(0, 12);
      for (const i of [0, 5, 8, 9, 11, 12, 13, 15]) {
        expect(moved.matrix[i]).toBe(p.matrix[i]);
      }
    }
  });

  it("refuses a matrix the engine can't derive rays and depth from, with why", () => {
    const sheared = Float64Array.from(perspective.matrix);
    sheared[4] = 0.1;
    expect(() => projectionFromMatrix(sheared)).toThrow(/sheared or turned/);
    const oblique = Float64Array.from(orthographic.matrix);
    oblique[8] = 0.2;
    expect(() => projectionFromMatrix(oblique)).toThrow(/oblique/);
    expect(() =>
      projectionFromOrthographic(
        { left: -1, right: 1, bottom: -1, top: 1 },
        0,
        Infinity,
      ),
    ).toThrow(/finite/);
    expect(() =>
      projectionFromFrustum({ left: 1, right: -1, bottom: -1, top: 1 }, 1),
    ).toThrow(/right > left/);
  });

  it("a camera holds a given projection as given, at any aspect, until the field of view is set", () => {
    const camera = cameraWith(orthographic);
    for (const aspect of [ASPECT, 0.5, 2]) {
      expect(Array.from(camera.projection(m4.mat4(), aspect))).toEqual(
        Array.from(orthographic.matrix),
      );
    }
    expect(camera.near).toBe(-10);
    expect(camera.far).toBe(1000);
    const record: CameraRecord = camera.record(WIDTH, HEIGHT, ROOT, 0);
    expect(Array.from(record.projection.matrix)).toEqual(
      Array.from(orthographic.matrix),
    );
    expect(record.projection.far).toBe(1000);
    // Its near plane can move, keeping the rest.
    camera.near = -20;
    expect(depthOf(camera.projection(m4.mat4(), ASPECT), -20)).toBeCloseTo(
      1,
      12,
    );
    camera.fov = 1;
    expect(camera.givenProjection).toBeUndefined();
    expect(camera.far).toBe(Infinity);
    expect(lensMeetsAtEye(camera.lens(ASPECT))).toBe(true);
  });
});

describe("a camera's given projection", () => {
  it("is checked as projectionFromMatrix checks one, its planes the matrix's", () => {
    const sheared = Float64Array.from(perspective.matrix);
    sheared[4] = 0.1;
    expect(() =>
      new Camera().setProjection({ matrix: sheared, near: 0.5, far: Infinity }),
    ).toThrow(/sheared or turned/);
    expect(() =>
      new Camera().setProjection({ ...orthographic, near: 0 }),
    ).toThrow(/aren't the matrix's/);
  });

  it("is the camera's own: what it hands out, and what it was given, can't change it", () => {
    const given = {
      ...orthographic,
      matrix: Float64Array.from(orthographic.matrix),
    };
    const camera = new Camera().setProjection(given);
    given.matrix[0] = 99;
    camera.givenProjection!.matrix[5] = 99;
    expect(Array.from(camera.projection(m4.mat4(), ASPECT))).toEqual(
      Array.from(orthographic.matrix),
    );
    const copy = new Camera().copyFrom(camera);
    camera.near = -20;
    expect(copy.near).toBe(-10);
    expect(depthOf(copy.projection(m4.mat4(), ASPECT), -10)).toBeCloseTo(1, 12);
  });

  it("bumps the version when it changes", () => {
    const camera = new Camera();
    const before = camera.version;
    camera.setProjection(orthographic);
    camera.near = -5;
    camera.setProjection(undefined);
    expect(camera.version).toBe(before + 3);
  });
});

describe("depth linearizes through the matrix", () => {
  it.each(ALL)(
    "%s: a depth's distance is the distance it was written at",
    (_, p) => {
      const lens = lensOf(p.matrix, p.near, p.far);
      const far = Math.min(p.far, 1e6);
      for (const s of [p.near, p.near + 0.25, 10, 100, 0.9 * far]) {
        const d = depthOf(p.matrix, s);
        expect(lensDepth(lens, s)).toBeCloseTo(d, 12);
        expect(lensDistance(lens, d) / s).toBeCloseTo(1, 9);
        // As a pick reads it: depth 0 is nothing drawn.
        expect(depthDistance(lens, d)! / s).toBeCloseTo(1, 9);
      }
      expect(depthDistance(lens, 0)).toBeUndefined();
    },
  );

  it("an orthographic depth is linear in distance; a perspective one is not", () => {
    const o = lensOf(orthographic.matrix, orthographic.near, orthographic.far);
    expect(lensDistance(o, 0.5)).toBeCloseTo(495, 9);
    const p = lensOf(perspective.matrix, perspective.near, perspective.far);
    expect(lensDistance(p, 0.5)).toBeCloseTo(1, 12);
  });
});

describe("pick rays come from the matrix", () => {
  it.each(ALL)("%s: the ray through a known point's pixel hits it", (_, p) => {
    const camera = cameraWith(p);
    const record = camera.record(WIDTH, HEIGHT, ROOT, 0);
    const lens = camera.lens(ASPECT);
    for (const [x, y, s] of [
      [0, 0, 50],
      [3, -2, 20],
      [-10, 7, 400],
      [12, 9, 30],
    ] as const) {
      const known = at(camera, x, y, s);
      const pixel = new Float64Array(2);
      const along = projectToPixel(record, known, pixel);
      expect(along).toBeCloseTo(s, 9);
      const ndcX = (pixel[0]! / WIDTH) * 2 - 1;
      const ndcY = 1 - (pixel[1]! / HEIGHT) * 2;
      // As a pick finds it: along the pixel's ray to the depth's distance.
      const hit = alongRay(camera, lens, ndcX, ndcY, s);
      for (let i = 0; i < 3; i++) {
        expect(hit[i]).toBeCloseTo(known[i]!, 7);
      }
      // As `Camera.ray` gives it: the point is on the ray.
      const origin = new Float64Array(3);
      const direction = new Float64Array(3);
      camera.ray(ndcX, ndcY, ASPECT, origin, direction);
      const t = Math.hypot(
        known[0]! - origin[0]!,
        known[1]! - origin[1]!,
        known[2]! - origin[2]!,
      );
      for (let i = 0; i < 3; i++) {
        expect(origin[i]! + direction[i]! * t).toBeCloseTo(known[i]!, 6);
      }
    }
  });

  it("an orthographic projection's rays are parallel, from across the view; the others' meet at the eye", () => {
    const rays = (p: CameraProjection) => {
      const camera = cameraWith(p);
      return [
        [-0.9, 0.8],
        [0.7, -0.6],
      ].map(([x, y]) => {
        const origin = new Float64Array(3);
        const direction = new Float64Array(3);
        camera.ray(x!, y!, ASPECT, origin, direction);
        return { origin, direction, position: camera.position };
      });
    };
    const [a, b] = rays(orthographic);
    expect(Array.from(a!.direction)).toEqual(Array.from(b!.direction));
    expect(Array.from(a!.direction)).toEqual([0, 0, -1]);
    expect(a!.origin[0]! - a!.position[0]!).toBeCloseTo(-36, 12);
    expect(b!.origin[1]! - b!.position[1]!).toBeCloseTo(-18, 12);
    for (const p of [perspective, offAxis]) {
      const [c, d] = rays(p);
      expect(Array.from(c!.origin)).toEqual(Array.from(c!.position));
      expect(Array.from(d!.origin)).toEqual(Array.from(d!.position));
      expect(Array.from(c!.direction)).not.toEqual(Array.from(d!.direction));
    }
  });

  it("an off-axis window's center ray leans as its window does", () => {
    const camera = cameraWith(offAxis);
    const direction = new Float64Array(3);
    camera.rayDirection(0, 0, ASPECT, direction);
    // The window's center: slope 0.2 across, 0.2 up.
    expect(direction[0]! / -direction[2]!).toBeCloseTo(0.2, 12);
    expect(direction[1]! / -direction[2]!).toBeCloseTo(0.2, 12);
  });
});

describe("culling planes come from the matrix", () => {
  /** A sphere is kept unless it is wholly outside a plane. */
  function keeps(camera: Camera, c: Float64Array, radius: number): boolean {
    const planes = camera.frustumPlanes(new Float64Array(20), ASPECT);
    const rel = [0, 1, 2].map((i) => c[i]! - camera.position[i]!);
    for (let k = 0; k < 5; k++) {
      const n = planes.subarray(k * 4, k * 4 + 4);
      if (
        n[0]! * rel[0]! + n[1]! * rel[1]! + n[2]! * rel[2]! + n[3]! <
        -radius
      ) {
        return false;
      }
    }
    return true;
  }

  it("perspective: keeps what the cone holds and drops what is beside or behind it", () => {
    const camera = cameraWith(perspective);
    // At 100 m the view is ±66.7 m across, ±50 m up.
    expect(keeps(camera, at(camera, 0, 0, 100), 1)).toBe(true);
    expect(keeps(camera, at(camera, 60, 45, 100), 1)).toBe(true);
    expect(keeps(camera, at(camera, 75, 0, 100), 1)).toBe(false);
    expect(keeps(camera, at(camera, 75, 0, 100), 10)).toBe(true);
    expect(keeps(camera, at(camera, 0, 0, -5), 1)).toBe(false);
  });

  it("orthographic: keeps its box at any distance, behind the camera to its near plane", () => {
    const camera = cameraWith(orthographic);
    expect(keeps(camera, at(camera, 38, 28, 900), 1)).toBe(true);
    expect(keeps(camera, at(camera, -38, -28, 5), 1)).toBe(true);
    expect(keeps(camera, at(camera, 42, 0, 900), 1)).toBe(false);
    expect(keeps(camera, at(camera, 0, -32, 5), 1)).toBe(false);
    expect(keeps(camera, at(camera, 0, 0, -5), 1)).toBe(true);
    expect(keeps(camera, at(camera, 0, 0, -12), 1)).toBe(false);
  });

  it("off-axis: keeps what its leaning window holds and drops its mirror", () => {
    const camera = cameraWith(offAxis);
    // At 100 m: −20 m to 60 m across, −10 m to 50 m up.
    expect(keeps(camera, at(camera, 55, 45, 100), 1)).toBe(true);
    expect(keeps(camera, at(camera, -55, -45, 100), 1)).toBe(false);
    expect(keeps(camera, at(camera, -15, -5, 100), 1)).toBe(true);
    expect(keeps(camera, at(camera, -25, 0, 100), 1)).toBe(false);
  });
});

describe("widened planes (prefetch) grow a view about its center", () => {
  it("a 3 × 3 capture's corner tile widens on every side", () => {
    // The whole capture spans slopes −0.3 to 0.3; its lower-left tile −0.3
    // to −0.1 each way, its principal point twice its half width off.
    const camera = cameraWith(
      projectionFromFrustum(
        { left: -0.3, right: -0.1, bottom: -0.3, top: -0.1 },
        1,
      ),
    );
    const inside = (planes: Float64Array, x: number, y: number) => {
      const p = at(camera, x * 100, y * 100, 100);
      const rel = [0, 1, 2].map((i) => p[i]! - camera.position[i]!);
      return [0, 4, 8, 12, 16].every(
        (o) =>
          planes[o]! * rel[0]! +
            planes[o + 1]! * rel[1]! +
            planes[o + 2]! * rel[2]! +
            planes[o + 3]! >=
          0,
      );
    };
    const own = camera.frustumPlanes(new Float64Array(20), ASPECT);
    const wide = camera.frustumPlanes(new Float64Array(20), ASPECT, 1.5);
    // A fifth of the tile's width past each edge (slopes at 100 m).
    for (const [x, y] of [
      [-0.32, -0.2],
      [-0.08, -0.2],
      [-0.2, -0.32],
      [-0.2, -0.08],
    ] as const) {
      expect(inside(own, x, y), `${x}, ${y}`).toBe(false);
      expect(inside(wide, x, y), `${x}, ${y} widened`).toBe(true);
    }
    // Past the widened edges (a half width out each way): still outside.
    expect(inside(wide, -0.36, -0.2)).toBe(false);
    expect(inside(wide, -0.04, -0.2)).toBe(false);
  });
});

describe("level of detail comes from the matrix", () => {
  /** 1 m of geometric error, in pixels, at a distance along the view. */
  function sse(p: CameraProjection, distance: number): number {
    const lens = lensOf(p.matrix, p.near, p.far);
    return screenSpaceError(1, distance, {
      height: HEIGHT,
      ...selectionLens(lens),
    });
  }

  it("perspective: halves with twice the distance, and refines only near", () => {
    // 300 px over a view 2 · 0.5 · d high.
    expect(sse(perspective, 100)).toBeCloseTo(3, 12);
    expect(sse(perspective, 50)).toBeCloseTo(6, 12);
    const refines = (d: number) => sse(perspective, d) > 4;
    expect([refines(50), refines(100)]).toEqual([true, false]);
  });

  it("orthographic: the same at every distance, its extent over the height", () => {
    // 300 px over 60 m.
    for (const d of [-5, 1, 10, 900]) {
      expect(sse(orthographic, d)).toBeCloseTo(5, 12);
    }
  });

  it("off-axis: its window's height, not a symmetric field of view's", () => {
    // The window is 0.6 m high per meter of distance.
    expect(sse(offAxis, 100)).toBeCloseTo(300 / 60, 12);
  });

  it("horizon and occlusion tests run only where the rays meet at the eye", () => {
    const of = (p: CameraProjection) =>
      selectionLens(lensOf(p.matrix, p.near, p.far)).noEyePoint;
    expect(of(perspective)).toBeUndefined();
    expect(of(offAxis)).toBeUndefined();
    expect(of(orthographic)).toBe(true);
  });
});

describe("shadow cascades fit any projection", () => {
  /**
   * Fits the cascades and checks each box holds the view's four corners at
   * both ends of its slice: the first from the near plane where that is
   * behind the camera (else from the splits' start, 1 m here), each next
   * from the split before.
   */
  function fitsCorners(p: CameraProjection): void {
    const camera = cameraWith(p);
    const out = createShadowCascades();
    // A low sun across the view, so the boxes' sides bound depth.
    fitShadowCascades(out, camera, ASPECT, [0.8, 0, 0.6], 100);
    expect(Array.from(out.splits).every(Number.isFinite)).toBe(true);
    expect(
      Array.from(out.texels).every((t) => t > 0 && Number.isFinite(t)),
    ).toBe(true);
    expect(Array.from(out.matrices).every(Number.isFinite)).toBe(true);
    const lens = camera.lens(ASPECT);
    const start = Math.min(Math.max(camera.near, 1), out.far / 4);
    const corner = (x: number, y: number, d: number) => {
      const across =
        x * lens.spanX + lens.offsetX + (x - lens.shiftX) * lens.tanX * d;
      const up =
        y * lens.spanY + lens.offsetY + (y - lens.shiftY) * lens.tanY * d;
      return [0, 1, 2].map(
        (i) =>
          camera.right[i]! * across +
          camera.up[i]! * up +
          camera.direction[i]! * d,
      );
    };
    for (let c = 0; c < 4; c++) {
      const from =
        c === 0 ? (lens.near < 0 ? lens.near : start) : out.splits[c - 1]!;
      const planes = out.planes[c]!;
      for (const d of [from, out.splits[c]!]) {
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          const q = corner(x, y, d);
          for (let k = 0; k < 5; k++) {
            const n = planes.subarray(k * 4, k * 4 + 4);
            expect(
              n[0]! * q[0]! + n[1]! * q[1]! + n[2]! * q[2]! + n[3]!,
              `cascade ${c}, plane ${k}, corner (${x}, ${y}) at ${d} m`,
            ).toBeGreaterThanOrEqual(-0.01);
          }
        }
      }
    }
  }

  it.each(ALL)(
    "%s: finite cascades whose boxes reach the view's corners",
    (_, p) => fitsCorners(p),
  );

  it("an off-axis perspective whose eye is 5 m behind the camera's position: slopes, spans, shifts and offsets at once", () => {
    // The off-axis matrix after a step of 5 m back along the view: view
    // z → z − 5 adds −5 times the depth column to the translation column.
    const m = Float64Array.from(offAxis.matrix);
    for (let r = 0; r < 4; r++) {
      m[12 + r] = m[12 + r]! - 5 * m[8 + r]!;
    }
    const behind = projectionFromMatrix(m);
    const lens = lensOf(behind.matrix, behind.near, behind.far);
    expect(behind.near).toBeCloseTo(-4.5, 9);
    expect(
      [lens.tanX, lens.spanX, lens.shiftX, lens.offsetX].every((v) => v !== 0),
    ).toBe(true);
    fitsCorners(behind);
  });

  it("a narrow orthographic view's first cascade reaches its near plane, 10 m behind the camera", () =>
    fitsCorners(
      projectionFromOrthographic(
        { left: -1, right: 1, bottom: -0.75, top: 0.75 },
        -10,
        1000,
      ),
    ));
});

describe("no engine code branches on a projection kind", () => {
  // The projection is a matrix with no kind (CS-1122 A): what a view needs
  // is derived from it. A branch on a kind would read as one of these.
  //
  // A lexical guard only: it reads lines, not meaning. Besides names and
  // strings for a kind, it catches a test of the matrix's w row (a
  // perspective's w = −z, an orthographic's w = 1) by element or by the
  // lens's terms, which is how a kind hides in arithmetic.
  const KIND =
    /\b(isOrtho\w*|isPersp\w*|projectionKind|ProjectionKind)\b|["'](orthographic|perspective)["']\s*[:)]|===?\s*["'](orthographic|perspective|ortho)["']|\.kind\s*===?\s*["'](orthographic|perspective)|\bwz\s*[!=]==?\s*-?[01]\b|\.(ww|wz)\s*[!=]==?\s*-?[01]\b|\[\s*(11|15|WZ|WW)\s*\]\s*[!=]==?/;
  // Where the matrix itself is read and checked, a test of its w row is the
  // derivation, not a branch on a kind; and a placement's affine check
  // reads a 4 × 4 that isn't a projection.
  const ALLOWED: readonly [RegExp, string][] = [
    [/core\/src\/scene\/projection\.ts$/, "the constructors and the lens"],
    [
      /core\/src\/scene\/Camera\.ts:\d+: if \(m\[15\] !== 0/,
      "a pinhole's intrinsics",
    ],
    [/core\/src\/math\/transforms\.ts:\d+: if \(m\[3\]/, "an affine check"],
  ];

  function files(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === "generated" || name === "node_modules") {
        continue;
      }
      if (statSync(path).isDirectory()) {
        files(path, out);
      } else if (/\.(ts|slang)$/.test(name)) {
        out.push(path);
      }
    }
    return out;
  }

  it("in any package's sources or shaders", () => {
    const root = join(import.meta.dirname, "..", "packages");
    const found: string[] = [];
    for (const pkg of readdirSync(root)) {
      const src = join(root, pkg, "src");
      try {
        statSync(src);
      } catch {
        continue;
      }
      for (const file of files(src)) {
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            const at = `${file}:${i + 1}: ${line.trim()}`;
            if (
              KIND.test(line) &&
              !/^\s*(\/\/|\*)/.test(line) &&
              !ALLOWED.some(([where]) => where.test(file) || where.test(at))
            ) {
              found.push(at);
            }
          });
      }
    }
    expect(found).toEqual([]);
  });

  it("would catch one", () => {
    expect(KIND.test('if (camera.kind === "orthographic") {')).toBe(true);
    expect(KIND.test("if (isOrthographic(projection)) {")).toBe(true);
    expect(KIND.test("if (lens.wz === 0) {")).toBe(true);
    expect(KIND.test("const parallel = m[15] === 1;")).toBe(true);
    expect(KIND.test("if (isOrtho) {")).toBe(true);
    expect(KIND.test('projection: "perspective" }')).toBe(false);
    expect(KIND.test('{ projection: "perspective" }')).toBe(false);
  });
});
