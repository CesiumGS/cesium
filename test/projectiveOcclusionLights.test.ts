// Occlusion culling, the occlusion feedback and the light grid for views
// whose rays don't meet at one eye point (CS-1297): each is derived from the
// view's projection through its lens (scene/projection.ts `CameraLens`), with
// no branch on a kind. A perspective, an orthographic (centered and off
// center) and an off-axis view are held to references computed another way:
//
// - the pyramid test (occlusionMath.ts `boxHidden`, hzbTest.slang's CPU twin)
//   against rays cast through every pixel of a drawn scene: the boxes it
//   hides are the boxes no pixel's ray reaches before the wall, and it never
//   hides one a ray reaches;
// - the light grid (scene/lights.ts `packViewLights`, then a CPU model of
//   lights.slang's `assign` and surface.slang's froxel lookup) against every
//   light summed at each point: the same light.
//
// Then a tick on the fake engine: an orthographic view culls in two phases,
// asks the feedback, and packs its lights.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  OCCLUSION_BIAS,
  PYRAMID_LENS_FLOATS,
  boxHidden,
  buildPyramid,
  pyramidLens,
  sphereHidden,
  writePyramidLens,
  type CameraBox,
  type PyramidCamera,
  type PyramidLevel,
} from "../packages/core/src/render/view/occlusionMath.ts";
import {
  lensDepth,
  lensDistance,
  lensOf,
  lensProject,
  lensRay,
  projectionFromFrustum,
  projectionFromIntrinsics,
  projectionFromOrthographic,
  type CameraLens,
  type CameraProjection,
} from "../packages/core/src/scene/projection.ts";
import {
  CLUSTERS,
  CLUSTER_LIGHTS,
  LIGHT_FLOATS,
  LIGHT_HEADER_FLOATS,
  LIGHTS_SIZE,
  froxelDepth,
  packViewLights,
  type LightCamera,
  type LightOptions,
} from "../packages/core/src/scene/lights.ts";
import { selectionViews } from "../packages/core/src/scene/tileSelection.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { OCCLUSION_CULL_BYTES } from "../packages/core/src/render/view/occlusionCull.ts";
import { LightHeaderLayout } from "../packages/core/src/render/generated/layouts.ts";
import { fakeEngine } from "./fakeGpu.ts";

const W = 128;
const H = 96;

/** The views: each projection, as a matrix, read through its lens. */
const PROJECTIONS: ReadonlyArray<[string, CameraProjection]> = [
  [
    "a perspective",
    projectionFromIntrinsics(
      { width: W, height: H, fx: 96, fy: 96, cx: W / 2, cy: H / 2 },
      0.5,
    ),
  ],
  [
    "an orthographic, its near plane behind the camera",
    projectionFromOrthographic(
      { left: -16, right: 16, bottom: -12, top: 12 },
      -50,
      400,
    ),
  ],
  [
    "an off-center orthographic",
    projectionFromOrthographic(
      { left: -4, right: 28, bottom: -20, top: 4 },
      1,
      400,
    ),
  ],
  [
    "an off-axis perspective (a tile of a wider view)",
    projectionFromFrustum(
      { left: -0.1, right: 0.7, bottom: -0.5, top: 0.1 },
      1,
    ),
  ],
  [
    "a perspective with a far plane at 400 m",
    projectionFromIntrinsics(
      { width: W, height: H, fx: 96, fy: 96, cx: W / 2, cy: H / 2 },
      0.5,
      400,
    ),
  ],
];

const lensFor = (p: CameraProjection): CameraLens =>
  lensOf(p.matrix, p.near, p.far);

/** A point of the ray through NDC (`x`, `y`) at `z` along the view, in camera space. */
function onRay(lens: CameraLens, x: number, y: number, z: number): number[] {
  const origin = new Float64Array(2);
  const slope = new Float64Array(2);
  lensRay(lens, x, y, origin, slope);
  return [origin[0]! + slope[0]! * z, origin[1]! + slope[1]! * z, z];
}

/** The pixel center's NDC (y up). */
const ndcOf = (i: number, j: number): [number, number] => [
  ((i + 0.5) / W) * 2 - 1,
  1 - ((j + 0.5) / H) * 2,
];

/** Where a ray (from `origin`, along `direction`) enters a box, along it; Infinity: it misses. */
function enters(
  origin: readonly number[],
  direction: readonly number[],
  box: { center: number[]; half: number[] },
): number {
  let t0 = -Infinity;
  let t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    const lo = box.center[a]! - box.half[a]!;
    const hi = box.center[a]! + box.half[a]!;
    if (direction[a] === 0) {
      if (origin[a]! < lo || origin[a]! > hi) {
        return Infinity;
      }
      continue;
    }
    const ta = (lo - origin[a]!) / direction[a]!;
    const tb = (hi - origin[a]!) / direction[a]!;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  return t0 <= t1 ? t0 : Infinity;
}

/** A pixel's ray: its start on the camera's plane and its direction per meter along the view. */
function pixelRay(lens: CameraLens, i: number, j: number) {
  const [x, y] = ndcOf(i, j);
  const origin = new Float64Array(2);
  const slope = new Float64Array(2);
  lensRay(lens, x, y, origin, slope);
  return {
    origin: [origin[0]!, origin[1]!, 0],
    direction: [slope[0]!, slope[1]!, 1],
  };
}

/**
 * A wall facing the camera across the view's center ray, `WALL_Z` m along
 * the view and `WALL_HALF` of the view's half size there on each side; sky
 * (depth 0) round it.
 */
const WALL_Z = 20;
const WALL_HALF = 0.4;

function wallOf(lens: CameraLens, z = WALL_Z) {
  const center = onRay(lens, 0, 0, z);
  const half = [
    (lens.spanX + lens.tanX * z) * WALL_HALF,
    (lens.spanY + lens.tanY * z) * WALL_HALF,
    0.01,
  ];
  return { center, half };
}

/** The drawn depth (reverse-Z, through the matrix's depth terms) of the wall, ray by ray. */
function drawWall(lens: CameraLens): PyramidLevel[] {
  const wall = wallOf(lens);
  const depth = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const ray = pixelRay(lens, i, j);
      if (enters(ray.origin, ray.direction, wall) < Infinity) {
        depth[j * W + i] = lensDepth(lens, WALL_Z - wall.half[2]!);
      }
    }
  }
  return buildPyramid(W, H, (x, y) => depth[y * W + x]!);
}

/**
 * The reference, by rays cast through every pixel's center: whether one
 * reaches the box before the wall (`seen`), and whether one reaches it at
 * all (`reached`). A box is hidden where it is reached and not seen.
 */
function castRays(
  lens: CameraLens,
  box: { center: number[]; half: number[] },
): { seen: boolean; reached: boolean } {
  const wall = wallOf(lens);
  let reached = false;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const ray = pixelRay(lens, i, j);
      const t = enters(ray.origin, ray.direction, box);
      if (t === Infinity) {
        continue;
      }
      reached = true;
      if (!(enters(ray.origin, ray.direction, wall) < t)) {
        return { seen: true, reached };
      }
    }
  }
  return { seen: false, reached };
}

const hiddenByRays = (
  lens: CameraLens,
  box: { center: number[]; half: number[] },
): boolean => {
  const { seen, reached } = castRays(lens, box);
  return reached && !seen;
};

const cameraBox = (b: { center: number[]; half: number[] }): CameraBox => ({
  center: b.center,
  axes: [b.half[0]!, 0, 0, 0, b.half[1]!, 0, 0, 0, b.half[2]!],
});

/**
 * Boxes about the view's center ray: behind the wall (hidden), beside it
 * (seen past its edge), in front of it, and reaching past its edge.
 */
function boxesFor(lens: CameraLens) {
  const at = (x: number, y: number, z: number, size: number) => {
    const center = onRay(lens, x, y, z);
    const s = (lens.spanY + lens.tanY * z) * size;
    return { center, half: [s, s, s] };
  };
  return {
    "behind the wall": at(0, 0, 60, 0.1),
    "behind the wall, off its middle": at(0.15, -0.1, 45, 0.08),
    "beside the wall": at(0.75, 0, 60, 0.1),
    "above the wall": at(0, 0.75, 60, 0.1),
    "in front of the wall": at(0, 0, 10, 0.1),
    "reaching past the wall's edge": at(0.3, 0, 60, 0.2),
  };
}

describe("the pyramid test through any lens (CS-1297)", () => {
  for (const [name, projection] of PROJECTIONS) {
    describe(name, () => {
      const lens = lensFor(projection);
      const camera: PyramidCamera = {
        frameWidth: W,
        frameHeight: H,
        ...pyramidLens(lens),
      };
      const levels = drawWall(lens);
      const boxes = boxesFor(lens);

      it("hides the boxes rays cast through every pixel find hidden, and no others", () => {
        const reference = Object.entries(boxes)
          .filter(([, b]) => hiddenByRays(lens, b))
          .map(([k]) => k);
        expect(reference).toEqual([
          "behind the wall",
          "behind the wall, off its middle",
        ]);
        // The tile queries' test (2 × 2 texels) and the draws' (8 × 8).
        for (const window of [2, 8]) {
          const culled = Object.entries(boxes)
            .filter(([, b]) =>
              boxHidden(levels, camera, cameraBox(b), undefined, window),
            )
            .map(([k]) => k);
          expect(culled, `window ${window}`).toEqual(reference);
        }
        // The draws' sphere: the box round it.
        const spheres = Object.entries(boxes)
          .filter(([, b]) =>
            sphereHidden(levels, camera, b.center, Math.hypot(...b.half)),
          )
          .map(([k]) => k);
        expect(spheres).toEqual(reference);
      });

      it("never hides a box a pixel's ray reaches before the wall", () => {
        let state = 12345;
        const random = () => {
          state = (state * 1664525 + 1013904223) >>> 0;
          return state / 4294967296;
        };
        let hidden = 0;
        for (let n = 0; n < 150; n++) {
          const z = WALL_Z + 1 + random() * 80;
          const b = {
            center: onRay(lens, random() * 1.6 - 0.8, random() * 1.6 - 0.8, z),
            half: [0.2 + random() * 2, 0.2 + random() * 2, 0.2 + random() * 2],
          };
          if (boxHidden(levels, camera, cameraBox(b), undefined, 8)) {
            hidden++;
            expect(castRays(lens, b).seen, JSON.stringify(b)).toBe(false);
          }
        }
        // Some were hidden: the check checked something.
        expect(hidden).toBeGreaterThan(0);
      });
    });
  }
});

describe("the pyramid test behind the camera's plane and at the far plane (CS-1297)", () => {
  const f = Math.fround;

  it("never hides a box between an orthographic's near plane and its camera's plane", () => {
    const lens = lensFor(PROJECTIONS[1]![1]);
    expect(lens.near).toBe(-50);
    const camera: PyramidCamera = {
      frameWidth: W,
      frameHeight: H,
      ...pyramidLens(lens),
    };
    const levels = drawWall(lens);
    let state = 4242;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    let tested = 0;
    for (let n = 0; n < 150; n++) {
      const half = 0.2 + random() * 2;
      const b = {
        // Corners between -48 and -2 m: in front of the wall, behind z = 0.
        center: onRay(
          lens,
          random() * 1.6 - 0.8,
          random() * 1.6 - 0.8,
          -45 + random() * 38,
        ),
        half: [half, half, half],
      };
      for (const window of [2, 8]) {
        expect(
          boxHidden(levels, camera, cameraBox(b), undefined, window),
          JSON.stringify(b),
        ).toBe(false);
      }
      if (castRays(lens, b).seen) {
        tested++;
      }
    }
    // Rays reached most of them: the boxes were in the view.
    expect(tested).toBeGreaterThan(100);
  });

  // The far plane: the depth there is within rounding of 0, so a relative
  // margin alone is too small. Each step of the draw (`zw - zz * s`, and the
  // box test's own nearest depth) is rounded to float32, as the GPU does.
  // A wall 0.5 m before the far plane, and one 5 mm before it (there the
  // depth is so near 0 that the rounding is most of the margin).
  const FAR_WALLS = [399.5, 399.995];

  /** A float32 ulp at `v`. */
  const ulp = (v: number) => 2 ** (Math.floor(Math.log2(Math.abs(v))) - 23);

  /**
   * The wall's depth as drawn: the distance along the view is a sum of
   * products of a rounded position and axes, off by two ulps of its largest
   * term toward the camera (the worst way), and by one more for each 16 m of
   * lateral offset `x`; then each step of `(zw - zz * s) / (ww - wz * s)` is
   * rounded.
   */
  const drawn = (lens: CameraLens, s: number, x: number) => {
    const at = f(f(s) - (2 + Math.floor(Math.abs(x) / 16)) * ulp(s));
    const numerator = f(f(lens.zw) - f(f(lens.zz) * at));
    return f(numerator / f(f(lens.ww) - f(f(lens.wz) * at)));
  };

  /** The nearest corner's depth as the test computes it, float32. */
  const tested = (lens: CameraLens, z: number) => {
    const at = f(z);
    const numerator = f(f(lens.zw) - f(f(lens.zz) * at));
    return f(numerator / f(f(lens.ww) - f(f(lens.wz) * at)));
  };

  function farWall(lens: CameraLens, wallZ: number): PyramidLevel[] {
    const wall = wallOf(lens, wallZ);
    const depth = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const ray = pixelRay(lens, i, j);
        if (enters(ray.origin, ray.direction, wall) < Infinity) {
          depth[j * W + i] = drawn(
            lens,
            wallZ - wall.half[2]!,
            ray.origin[0]! + ray.direction[0]! * wallZ,
          );
        }
      }
    }
    return buildPyramid(W, H, (x, y) => depth[y * W + x]!);
  }

  /** Whether the test hides boxes `ulps` float32 ulps in front of the wall's face, the wall's lateral offsets as drawn. */
  const hiddenInFront = (
    projection: CameraProjection,
    wallZ: number,
    ulps: number,
    rounding?: number,
  ) => {
    const lens = lensFor(projection);
    const camera: PyramidCamera = {
      frameWidth: W,
      frameHeight: H,
      ...pyramidLens(lens),
    };
    const levels = farWall(lens, wallZ);
    const face = wallZ - 0.01;
    const z = face - ulps * ulp(face);
    // The box test's nearest depth, rounded; the box that has it exactly.
    const rounded = tested(lens, z);
    const seen = lensDistance(lens, rounded);
    const half = 0.02 * (lens.spanY + lens.tanY * z);
    const box: CameraBox = {
      center: onRay(lens, 0, 0, seen + 0.01),
      axes: [half, 0, 0, 0, half, 0, 0, 0, 0.01],
    };
    return boxHidden(levels, camera, box, OCCLUSION_BIAS, 2, rounding);
  };

  const ULPS = [0, 1, 2, 3, 4, 6];
  const finiteFar = PROJECTIONS.filter(([, p]) => p.far === 400);

  it("has finite-far views to test", () => {
    expect(finiteFar.length).toBe(3);
  });

  for (const [name, projection] of finiteFar) {
    for (const wallZ of FAR_WALLS) {
      it(`keeps a box a few float32 ulps before ${name}'s wall at ${wallZ} m visible`, () => {
        for (const ulps of ULPS) {
          expect(hiddenInFront(projection, wallZ, ulps), `${ulps} ulps`).toBe(
            false,
          );
        }
      });
    }

    it(`hides one without the rounding term on ${name}, with the wall 5 mm before the far plane`, () => {
      // The term is the margin there: with 0 in its place boxes go hidden.
      const lost = ULPS.filter((ulps) =>
        hiddenInFront(projection, FAR_WALLS[1]!, ulps, 0),
      );
      expect(lost.length, name).toBeGreaterThan(0);
    });
  }
});

// A CPU model of the light grid, read from the packed header and lights as
// the GPU reads them (float32): lights.slang's `assign` (each froxel's
// lights, its brightest CLUSTER_LIGHTS) and surface.slang's lookup (a point's
// froxel). Its formulas are the shaders' (checked below).

interface Grid {
  lists: Uint32Array[];
  dims: [number, number, number];
}

function assign(table: Float32Array): Grid {
  const h = table;
  const dims: [number, number, number] = [h[0]!, h[1]!, h[2]!];
  const total = h[3]!;
  const [near, scale, tanX, tanY] = [h[4]!, h[5]!, h[6]!, h[7]!];
  const forward = [h[8]!, h[9]!, h[10]!];
  const right = [h[12]!, h[13]!, h[14]!];
  const shiftX = h[15]!;
  const up = [h[16]!, h[17]!, h[18]!];
  const shiftY = h[19]!;
  const [spanX, spanY, offsetX, offsetY] = [h[20]!, h[21]!, h[22]!, h[23]!];
  const o = h[24]!;
  const dot = (a: number[], b: ArrayLike<number>) =>
    a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const light = (l: number) => {
    const at = LIGHT_HEADER_FLOATS + l * LIGHT_FLOATS;
    const c = h.subarray(at, at + 3);
    return {
      v: [dot(right, c), dot(up, c), dot(forward, c)],
      reach: h[at + 3]!,
      brightest: Math.max(h[at + 4]!, h[at + 5]!, h[at + 6]!),
    };
  };
  const lists: Uint32Array[] = [];
  for (let k = 0; k < dims[2]; k++) {
    for (let j = 0; j < dims[1]; j++) {
      for (let i = 0; i < dims[0]; i++) {
        const ndcX = [(i / dims[0]) * 2 - 1, ((i + 1) / dims[0]) * 2 - 1];
        const ndcY = [1 - ((j + 1) / dims[1]) * 2, 1 - (j / dims[1]) * 2];
        const sx = ndcX.map((n) => (n - shiftX) * tanX);
        const sy = ndcY.map((n) => (n - shiftY) * tanY);
        const ox = ndcX.map((n) => n * spanX + offsetX);
        const oy = ndcY.map((n) => n * spanY + offsetY);
        const z0 = o + (near - o) * Math.exp(k / scale);
        const z1 = o + (near - o) * Math.exp((k + 1) / scale);
        const lo = [
          Math.min(ox[0]! + sx[0]! * z0, ox[0]! + sx[0]! * z1),
          Math.min(oy[0]! + sy[0]! * z0, oy[0]! + sy[0]! * z1),
          z0,
        ];
        const hi = [
          Math.max(ox[1]! + sx[1]! * z0, ox[1]! + sx[1]! * z1),
          Math.max(oy[1]! + sy[1]! * z0, oy[1]! + sy[1]! * z1),
          z1,
        ];
        const kept: Array<{ l: number; s: number }> = [];
        for (let l = 0; l < total; l++) {
          const { v, reach, brightest } = light(l);
          // The tile's side planes, through its edge rays.
          const outside = (n: number[], w: number, len: number) =>
            (n[0]! * v[0]! + n[1]! * v[1]! + n[2]! * v[2]! + w) / len > reach;
          if (
            outside([-1, 0, sx[0]!], ox[0]!, Math.hypot(1, sx[0]!)) ||
            outside([1, 0, -sx[1]!], -ox[1]!, Math.hypot(1, sx[1]!)) ||
            outside([0, -1, sy[0]!], oy[0]!, Math.hypot(1, sy[0]!)) ||
            outside([0, 1, -sy[1]!], -oy[1]!, Math.hypot(1, sy[1]!))
          ) {
            continue;
          }
          const d = v.map((x, a) => x - Math.min(Math.max(x, lo[a]!), hi[a]!));
          const d2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2;
          if (d2 > reach * reach) {
            continue;
          }
          kept.push({ l, s: brightest / Math.max(d2, 1) });
        }
        kept.sort((a, b) => b.s - a.s);
        lists.push(
          Uint32Array.from(kept.slice(0, CLUSTER_LIGHTS).map((e) => e.l)),
        );
      }
    }
  }
  return { lists, dims };
}

/** The point's froxel's lights: surface.slang `punctualLight`'s lookup. */
function froxelLights(
  table: Float32Array,
  grid: Grid,
  lens: CameraLens,
  point: readonly number[],
): Uint32Array | undefined {
  const [near, scale] = [table[4]!, table[5]!];
  const far = table[11]!;
  const o = table[24]!;
  const z = point[2]!;
  if (z < near || z >= far) {
    return undefined;
  }
  const ndc = new Float64Array(2);
  lensProject(lens, point[0]!, point[1]!, z, ndc);
  const u = (ndc[0]! + 1) / 2;
  const v = (1 - ndc[1]!) / 2;
  const [dx, dy, dz] = grid.dims;
  const i = Math.min(Math.floor(u * dx), dx - 1);
  const j = Math.min(Math.floor(v * dy), dy - 1);
  const k = Math.min(
    Math.floor(Math.log((z - o) / (near - o)) * scale),
    dz - 1,
  );
  return grid.lists[(k * dy + j) * dx + i];
}

/** Illuminance at `point` from a light (candela over distance squared, glTF's window). */
function illuminance(
  light: { position: number[]; reach: number; intensity: number },
  point: readonly number[],
): number {
  const d2 = Math.max(
    (light.position[0]! - point[0]!) ** 2 +
      (light.position[1]! - point[1]!) ** 2 +
      (light.position[2]! - point[2]!) ** 2,
    1e-4,
  );
  const ratio2 = d2 / (light.reach * light.reach);
  const window = Math.min(Math.max(1 - ratio2 * ratio2, 0), 1);
  return (light.intensity * window * window) / d2;
}

describe("the light grid through any lens (CS-1297)", () => {
  // The camera at the origin looking down +z, x right, y up: camera space is
  // render space, so a light's packed position is its camera-space one.
  const axes = {
    position: [0, 0, 0],
    direction: [0, 0, 1],
    up: [0, 1, 0],
    right: [1, 0, 0],
  };
  const transform = { index: 0, generation: 0 };

  for (const [name, projection] of PROJECTIONS) {
    it(`gives ${name} the same light as every light summed`, () => {
      const lens = lensFor(projection);
      const camera: LightCamera = { ...axes, ...lens };
      let state = 777;
      const random = () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
      // Lights through the view's volume and round it, some beside the
      // camera's position (in an orthographic's image, behind a
      // perspective's eye).
      const lights: Array<{
        options: LightOptions;
        position: number[];
        reach: number;
        intensity: number;
      }> = [];
      for (let n = 0; n < 40; n++) {
        const z = lens.near + random() * 120 - 10;
        const position = onRay(
          lens,
          random() * 2.6 - 1.3,
          random() * 2.6 - 1.3,
          z,
        );
        const range = 2 + random() * 8;
        const intensity = 1e4 * (0.2 + random());
        lights.push({
          options: { type: "point", intensity, range, transform },
          position,
          reach: range,
          intensity,
        });
      }
      const table = new Float32Array(LIGHTS_SIZE / 4);
      const count = packViewLights(
        table,
        0,
        (visit) => {
          for (const l of lights) {
            const m = new Float64Array(16);
            m[0] = m[5] = m[10] = m[15] = 1;
            m.set(l.position, 12);
            visit(l.options, m);
          }
        },
        camera,
        1,
      );
      expect(count).toBeGreaterThan(10);
      const grid = assign(table);
      // No froxel full: its list is every light that meets it.
      expect(Math.max(...grid.lists.map((l) => l.length))).toBeLessThan(
        CLUSTER_LIGHTS,
      );
      let lit = 0;
      for (let n = 0; n < 2000; n++) {
        const z = lens.near + 0.01 + random() * 130;
        const point = onRay(lens, random() * 2 - 1, random() * 2 - 1, z);
        // Every light, as the GPU holds it (float32), summed.
        const reference = lights.reduce(
          (sum, l) =>
            sum +
            illuminance(
              {
                position: l.position.map(Math.fround),
                reach: Math.fround(l.reach),
                intensity: Math.fround(l.intensity),
              },
              point,
            ),
          0,
        );
        const list = froxelLights(table, grid, lens, point);
        let clustered = 0;
        for (const l of list ?? []) {
          const at = LIGHT_HEADER_FLOATS + l * LIGHT_FLOATS;
          clustered += illuminance(
            {
              position: [table[at]!, table[at + 1]!, table[at + 2]!],
              reach: table[at + 3]!,
              intensity: table[at + 4]!,
            },
            point,
          );
        }
        // To the order of the sums.
        expect(Math.abs(clustered - reference)).toBeLessThanOrEqual(
          1e-12 * Math.max(reference, 1),
        );
        if (reference > 0) {
          lit++;
        }
      }
      // Most of the points were lit by something: the sums compared light.
      expect(lit).toBeGreaterThan(200);
    });
  }

  it("slices a perspective's depth from its eye, as it always has", () => {
    const lens = lensFor(PROJECTIONS[0]![1]);
    // The origin is the eye, at the camera's position (0, or −0).
    const depth = (reach: number) => {
      const d = froxelDepth(lens, reach);
      return { ...d, origin: d.origin + 0 };
    };
    expect(depth(100)).toEqual({ start: 0.5, far: 100, origin: 0 });
    // Without lights reaching past it, twice the near plane.
    expect(depth(-Infinity)).toEqual({ start: 0.5, far: 1, origin: 0 });
  });

  it("slices an orthographic's from as far before its near plane as the grid is deep", () => {
    const lens = lensFor(PROJECTIONS[1]![1]);
    expect(froxelDepth(lens, 150)).toEqual({
      start: -50,
      far: 150,
      origin: -250,
    });
    // Each slice at most twice as deep as the one before.
    const { start, far, origin } = froxelDepth(lens, 150);
    expect((far - origin) / (start - origin)).toBe(2);
  });

  it("is the shaders' arithmetic", () => {
    const read = (file: string) =>
      readFileSync(
        new URL(`../packages/core/src/shaders/${file}`, import.meta.url),
        "utf8",
      );
    const lightsSlang = read("lights.slang");
    for (const line of [
      "float2 ox = ndcX * h.origins.x + h.origins.z;",
      "float4 left = float4(-1.0, 0.0, sx.x, ox.x) * rsqrt(1.0 + sx.x * sx.x);",
      "float4 right = float4(1.0, 0.0, -sx.y, -ox.y) * rsqrt(1.0 + sx.y * sx.y);",
      "float z0 = o + (h.depth.x - o) * exp(float(k) / h.depth.y);",
      "float3 lo = float3(min(ox.x + sx.x * z0, ox.x + sx.x * z1),",
    ]) {
      expect(lightsSlang).toContain(line);
    }
    // The box test: its lens projection and its final threshold, with the
    // margin that follows the box's distance (occlusionMath.ts `boxHidden`).
    const hzb = read("hzbTest.slang");
    for (const line of [
      "float2 halfSize = origins.xy + slopes.xy * p.z;",
      "float2 ndc = (p.xy - origins.zw + slopes.zw * slopes.xy * p.z) / halfSize;",
      "reach = max(reach, max(abs(p.x), max(abs(p.y), abs(p.z))));",
      "return farthest > nearest * (1.0 + bias) + DEPTH_ROUNDING * abs(terms.x) * reach / w;",
    ]) {
      expect(hzb).toContain(line);
    }
    expect(read("surface.slang")).toContain(
      "uint k = min(uint(log((z - o) / (h.depth.x - o)) * h.depth.y), dims.z - 1u);",
    );
    expect(LIGHT_HEADER_FLOATS * 4).toBe(112);
    expect(lightsSlang).toContain("HEADER_BYTES = 112u;");
    expect(read("surface.slang")).toContain("LIGHT_HEADER_BYTES = 112u;");
    expect(LIGHT_HEADER_FLOATS * 4).toBe(LightHeaderLayout.size);
    expect(CLUSTERS[2]).toBe(32);
  });
});

describe("an orthographic view on the fake engine (CS-1297)", () => {
  const square: MeshData = {
    positions: new Float32Array([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };

  it("culls its draws in two phases, asks the occlusion feedback and packs its lights", async () => {
    const engine = await fakeEngine();
    try {
      const world = engine.createWorld({
        maxDraws: 16,
        vertexBytes: 1 << 16,
        indexBytes: 1 << 16,
      });
      world.addDraw({
        mesh: world.addMesh(square),
        origin: Float64Array.of(0, 0, 10),
      });
      // A light beside the camera's position, in the orthographic's image.
      const lamp = world.addTransform(
        Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 6, 0, 0, 1),
      );
      world.addLight({
        type: "point",
        intensity: 1e4,
        range: 20,
        transform: lamp,
      });
      const view = engine.addView({
        target: new OffscreenTarget(64, 48),
        world,
      });
      view.camera.position.set([0, 0, 0]);
      view.camera.direction.set([0, 0, 1]);
      view.camera.orient(Float64Array.of(0, 1, 0));
      view.camera.setProjection(
        projectionFromOrthographic(
          { left: -16, right: 16, bottom: -12, top: 12 },
          -50,
          400,
        ),
      );
      const pipelines: unknown[] = [];
      const device = engine.gpu.device as unknown as Record<string, unknown>;
      const createEncoder = device.createCommandEncoder as (
        d?: GPUCommandEncoderDescriptor,
      ) => GPUCommandEncoder;
      device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) => {
        const enc = createEncoder(d) as unknown as Record<string, unknown>;
        const begin = enc.beginComputePass as (
          d?: GPUComputePassDescriptor,
        ) => GPUComputePassEncoder;
        enc.beginComputePass = (desc?: GPUComputePassDescriptor) => {
          const pass = begin(desc) as unknown as Record<string, unknown>;
          pass.setPipeline = (p: GPUComputePipeline) => {
            pipelines.push(p);
          };
          return pass as unknown as GPUComputePassEncoder;
        };
        return enc as unknown as GPUCommandEncoder;
      };
      engine.renderFrame();
      expect(pipelines).toContain(engine.ctx.pipelines.cullRecordsOccluded);
      expect(pipelines).toContain(engine.ctx.pipelines.retestOccluded);
      // Its lights: the lamp, 6 m right of the camera's position.
      expect(engine.raster.lightData[3]).toBe(1);
      expect(engine.raster.lightData[LIGHT_HEADER_FLOATS]).toBe(6);
      // Selection asks it about boxes, as it asks a perspective view.
      const [selection] = selectionViews(engine, world, view.bodyAnchor!);
      expect(selection!.noEyePoint).toBe(true);
      expect(selection!.occlusion).toBeDefined();
    } finally {
      engine.destroy();
    }
  });
});

// The structs' sizes and offsets, from the Slang reflection (generated/*.json),
// against what the TypeScript writes.

interface Field {
  name: string;
  binding: { offset: number; size: number };
  type: { fields?: Field[] };
}

/** The first constant buffer's struct: its size, and its fields by name. */
function structOf(file: string, name: string) {
  const json = JSON.parse(
    readFileSync(
      new URL(
        `../packages/core/src/shaders/generated/${file}`,
        import.meta.url,
      ),
      "utf8",
    ),
  ) as {
    parameters: Array<{
      type: {
        kind: string;
        elementType: { name: string; fields: Field[] };
        elementVarLayout: { binding: { size: number } };
      };
    }>;
  };
  const buffer = json.parameters.find(
    (p) => p.type.kind === "constantBuffer" && p.type.elementType.name === name,
  )!.type;
  const fields: Record<string, Field> = {};
  for (const field of buffer.elementType.fields) {
    fields[field.name] = field;
  }
  return { size: buffer.elementVarLayout.binding.size, fields };
}

describe("the occlusion uniforms and the light header, from the reflection (CS-1297)", () => {
  it("sizes cull.slang's OcclusionCull to OCCLUSION_CULL_BYTES, its lenses where the TypeScript writes them", () => {
    const { size, fields } = structOf("cull.json", "OcclusionCull");
    expect(size).toBe(OCCLUSION_CULL_BYTES);
    // Six axes (four floats each), then two lenses, then the words.
    expect(fields.lastLens!.binding.offset).toBe(6 * 16);
    expect(fields.lens!.binding.offset).toBe(6 * 16 + PYRAMID_LENS_FLOATS * 4);
    expect(fields.lens!.binding.size).toBe(PYRAMID_LENS_FLOATS * 4);
    expect(fields.width!.binding.offset).toBe(
      (6 * 4 + 2 * PYRAMID_LENS_FLOATS) * 4,
    );
  });

  it("sizes occlusionQuery.slang's QueryParams to occlusionPass's PARAMS_BYTES, its lens at 16", () => {
    const { size, fields } = structOf("occlusionQuery.json", "QueryParams");
    expect(size).toBe(80);
    expect(size).toBe(16 + PYRAMID_LENS_FLOATS * 4);
    expect(fields.lens!.binding.offset).toBe(16);
    const source = readFileSync(
      new URL(
        "../packages/core/src/render/view/occlusionPass.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).toContain(
      "const PARAMS_BYTES = 16 + PYRAMID_LENS_FLOATS * 4;",
    );
  });

  it("writes PyramidLens's four vec4 where the reflection has them", () => {
    const lens = fields_("cull.json");
    const written = new Float32Array(PYRAMID_LENS_FLOATS);
    // Each slot its own index, so a field written elsewhere shows.
    const lensIn = lensFor(PROJECTIONS[0]![1]);
    writePyramidLens(written, 0, { ...pyramidLens(lensIn) }, 0.25);
    const at = (name: string) => lens[name]!.binding.offset / 4;
    expect(at("slopes")).toBe(0);
    expect(written[0]).toBe(Math.fround(lensIn.tanX));
    expect(written[at("origins")]).toBe(Math.fround(lensIn.spanX));
    expect(written[at("depth")]).toBe(Math.fround(lensIn.zz));
    expect(written[at("near")]).toBe(Math.fround(lensIn.near));
    expect(written[at("near") + 1]).toBe(0.25);
  });
});

/** PyramidLens's fields by name, from cull.json. */
function fields_(file: string): Record<string, Field> {
  const lens = structOf(file, "OcclusionCull").fields.lens!;
  const out: Record<string, Field> = {};
  for (const field of lens.type.fields!) {
    out[field.name] = field;
  }
  return out;
}
