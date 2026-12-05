// CS-1464: a picked position is placed on the ray through the pixel's
// center (`corePick`), from the depth the pick pass read. That depth was
// multisample 0's, which WebGPU's standard 4× pattern puts 0.4 px from the
// center (0.125 px left, 0.375 px up): on a surface sloped along the view,
// the position came out tens of millimeters along the ray from the
// surface's point at 50 m (a host measured 20 to 38 mm at 47 to 62 m). The
// pick pass now writes every sample's depth and which hold the picked
// feature, and `pixelCenterDepth` fits the depth at the center.
//
// The answer is analytic: a plane at a stated distance along the view axis,
// tilted about the camera's right axis, intersected with each sample's ray
// and the center's ray in float64. The fake GPU's pick pass is answered with
// those depths rounded to float32, as a depth32float target holds them. So
// the bound checked is the reconstruction's precision from what the depth
// buffer holds, not the position's accuracy against the content:
// depth32float rounds a reverse-Z depth (near / distance) to within 2⁻²⁴ of
// itself, which is 2⁻²⁴ of the distance, 3 µm at 50 m. The fit's weights
// are positive and sum to 1 (a quarter each of four; with three, a half
// each of the diagonal pair whose midpoint is the center), so it is off by
// no more than one sample's rounding. 4 × 2⁻²⁴ of the distance (12 µm at
// 50 m) is a conservative bound on that. The GPU's own float32 vertex
// transform and depth interpolation are not modeled here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import { Camera } from "../packages/core/src/scene/Camera.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { type View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { AnchorHandle } from "../packages/core/src/scene/world/types.ts";
import { UNDERLAY_DEPTH } from "../packages/core/src/render/layout.ts";
import {
  MAX_CORRECTION,
  SAMPLE_OFFSETS,
  pickedDepth,
  pixelCenterDepth,
} from "../packages/core/src/render/view/pickDepth.ts";
import {
  lensDepth,
  lensDistance,
  lensOf,
  newLens,
  projectionFromOrthographic,
} from "../packages/core/src/scene/projection.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
/** A 1080p view: a CSS pixel at 1 is a device pixel (an offscreen target). */
const WIDTH = 1920;
const HEIGHT = 1080;
/** The pixel picked, near the view's center. */
const PX = 960;
const PY = 540;
/** Sample 0 alone: the pick pass as it was. */
const SAMPLE_0 = 1;
const ALL_FOUR = 15;
/** A perspective with an infinite far plane, near 0.1 m: distance 0.1 / depth. */
const PERSPECTIVE = newLens();

/** A plane: a point on it, and its unit normal. */
interface Plane {
  point: number[];
  normal: number[];
}

let engine: Engine;
let world: World;
let earth: AnchorHandle;
let view: View;
let featureId: number;
/** The surface the next pick pass sees, and which samples hold its feature. */
let surface: { plane: Plane; same: number };

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const distance = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/**
 * The direction, per meter along the view axis, through the point `(sx,
 * sy)` in device pixels (y down) of `camera`'s perspective, as
 * test/corePick.test.ts's `expectedAt` builds it.
 */
function rayThrough(camera: Camera, sx: number, sy: number): number[] {
  const tanY = Math.tan(camera.fovy(WIDTH / HEIGHT) / 2);
  const tanX = tanY * (WIDTH / HEIGHT);
  const ndcX = (sx / WIDTH) * 2 - 1;
  const ndcY = 1 - (sy / HEIGHT) * 2;
  return [0, 1, 2].map(
    (i) =>
      camera.direction[i]! +
      ndcX * tanX * camera.right[i]! +
      ndcY * tanY * camera.up[i]!,
  );
}

/** The distance along `camera`'s view axis where its ray through `(sx, sy)` meets `plane`. */
function alongAxis(camera: Camera, plane: Plane, sx: number, sy: number) {
  const ray = rayThrough(camera, sx, sy);
  const toPlane = [0, 1, 2].map((i) => plane.point[i]! - camera.position[i]!);
  return dot(plane.normal, toPlane) / dot(plane.normal, ray);
}

/** Where the ray through the picked pixel's center meets `plane`: the analytic answer. */
function centerHit(camera: Camera, plane: Plane): number[] {
  const z = alongAxis(camera, plane, PX + 0.5, PY + 0.5);
  const ray = rayThrough(camera, PX + 0.5, PY + 0.5);
  return [0, 1, 2].map((i) => camera.position[i]! + z * ray[i]!);
}

/**
 * The pick pass's words (shaders/pick.slang) over `plane`: each sample's
 * reverse-Z depth (near / distance) rounded to float32, as depth32float
 * holds it, and `same`'s samples holding the feature.
 */
function passWords(camera: Camera, plane: Plane, same: number): Uint32Array {
  const words = new Uint32Array(8);
  const floats = new Float32Array(words.buffer);
  words[0] = featureId;
  words[2] = same;
  SAMPLE_OFFSETS.forEach(([du, dv], i) => {
    const z = alongAxis(camera, plane, PX + 0.5 + du, PY + 0.5 + dv);
    floats[i === 0 ? 1 : 3 + i] = Math.fround(camera.near / z);
  });
  return words;
}

/**
 * A plane `range` m along `camera`'s view axis, its normal turned `incidence`
 * radians from facing the camera, toward the camera's up axis turned
 * `azimuth` radians toward its right axis. With no azimuth the plane turns
 * about the right axis, so the depth changes up the image, where sample 0
 * is 0.375 px off the center; at 90° it changes across the image (0.125 px).
 */
function tilted(
  camera: Camera,
  range: number,
  incidence: number,
  azimuth = 0,
): Plane {
  const point = [0, 1, 2].map(
    (i) => camera.position[i]! + range * camera.direction[i]!,
  );
  const normal = [0, 1, 2].map(
    (i) =>
      -Math.cos(incidence) * camera.direction[i]! +
      Math.sin(incidence) *
        (Math.cos(azimuth) * camera.up[i]! +
          Math.sin(azimuth) * camera.right[i]!),
  );
  return { point, normal };
}

/** Answers each pick pass with `surface`'s words, mapped at once. */
function answerPicks(): void {
  const picks = engine.raster.picks;
  picks.push = (...items) => {
    for (const item of items) {
      const words = passWords(view.camera, surface.plane, surface.same);
      item.readback = {
        mapAsync: () => Promise.resolve(),
        getMappedRange: () => words.buffer.slice(0),
        unmap: () => {},
        destroy: () => {},
      } as unknown as GPUBuffer;
    }
    return Array.prototype.push.apply(picks, items);
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The picked position's distance from the analytic center hit, m. */
async function pickError(plane: Plane, same: number): Promise<number> {
  surface = { plane, same };
  const point = view.pickPoint(PX, PY);
  engine.renderFrame();
  await settle();
  const pick = (await point)!;
  expect(pick).toBeDefined();
  return distance(pick.position, centerHit(view.camera, plane));
}

beforeEach(async () => {
  vi.spyOn(performance, "now").mockImplementation(() => 1000);
  engine = await fakeEngine();
  answerPicks();
  world = engine.createWorld({ maxDraws: 4 });
  earth = world.bodyAnchor(EARTH);
  const draw = world.addDraw({
    mesh: world.addMesh(createBox()),
    origin: Float64Array.of(R, 0, 0),
    parent: earth,
    name: "box",
  });
  featureId = 0;
  for (let id = 1; id < 10_000 && featureId === 0; id++) {
    if (world.slotOfWord(id)?.slot === draw.index) {
      featureId = id;
    }
  }
  view = engine.addView({
    target: new OffscreenTarget(WIDTH, HEIGHT),
    world,
  });
  // 1.7 m above the equator at the prime meridian, looking north, level.
  const camera = new Camera();
  camera.position.set([R + 1.7, 0, 0]);
  camera.direction.set([0, 0, 1]);
  camera.orient(Float64Array.of(1, 0, 0));
  view.setCameraFromAnchor(earth, camera);
});

afterEach(() => {
  engine.destroy();
  vi.restoreAllMocks();
});

describe("a picked position from the depth buffer (CS-1464)", () => {
  // The host's distances, and surfaces from facing the camera to 70°,
  // sloped up the image, across it, or both.
  const cases = (
    [
      [47, 45, 0],
      [50, 0, 0],
      [50, 45, 0],
      [50, 60, 0],
      [62, 70, 0],
      [50, 60, 35],
      [62, 70, 90],
      [47, 45, 135],
    ] as const
  ).map(([range, degrees, azimuth]) => ({
    range,
    degrees,
    azimuth,
    mm: ((4 * 2 ** -24 * range) / 1e-3).toFixed(3),
  }));
  it.each(cases)(
    "a plane $range m along the view, turned $degrees° (its slope $azimuth° from up the image): within 4 × 2⁻²⁴ of the distance ($mm mm) of the analytic point",
    async ({ range, degrees, azimuth }) => {
      const plane = tilted(
        view.camera,
        range,
        (degrees * Math.PI) / 180,
        (azimuth * Math.PI) / 180,
      );
      const error = await pickError(plane, ALL_FOUR);
      expect(error).toBeLessThanOrEqual(4 * 2 ** -24 * range);
    },
  );

  it("sample 0's depth alone, as the pick pass read it before, misses by tens of millimeters at 50 m", async () => {
    // What the host saw: the plane 50 m away, turned 45°, sample 0 alone.
    const plane = tilted(view.camera, 50, Math.PI / 4);
    const error = await pickError(plane, SAMPLE_0);
    // A device pixel at 50 m is 2 × 50 m × tan(fovy / 2) / 1080 tall;
    // sample 0 is 0.375 of it up the image, and at 45° the surface moves as
    // far along the view axis as it does across it.
    const fovy = view.camera.fovy(WIDTH / HEIGHT);
    const pixel = (2 * 50 * Math.tan(fovy / 2)) / HEIGHT;
    expect(error).toBeGreaterThan(0.5 * 0.375 * pixel);
    expect(error).toBeGreaterThan(0.01);
  });

  it("with three samples on the feature, the plane through them gives the center", async () => {
    const plane = tilted(view.camera, 50, Math.PI / 3, Math.PI / 5);
    for (const same of [0b0111, 0b1011, 0b1101]) {
      const error = await pickError(plane, same);
      expect(error).toBeLessThanOrEqual(4 * 2 ** -24 * 50);
    }
  });
});

describe("pixelCenterDepth", () => {
  /** An affine depth over the pixel: its value at the center, and its slopes per device pixel. */
  const affine = (c: number, gx: number, gy: number) =>
    SAMPLE_OFFSETS.map(([u, v]) => c + gx * u + gy * v);

  it("with all four samples, is the affine depth at the center (their mean)", () => {
    const depths = affine(2e-3, 3e-7, -5e-7);
    expect(pixelCenterDepth(depths, ALL_FOUR, PERSPECTIVE)).toBeCloseTo(
      2e-3,
      18,
    );
  });

  it("with sample 0 and two others, is the plane through the three at the center", () => {
    const depths = affine(2e-3, 3e-7, -5e-7);
    for (const same of [0b0111, 0b1011, 0b1101]) {
      expect(
        Math.abs(pixelCenterDepth(depths, same, PERSPECTIVE) - 2e-3),
      ).toBeLessThan(1e-18);
    }
  });

  it("with sample 0 and one other, is their mean; alone, sample 0's", () => {
    const depths = [1024, 1025, 1026, 1027].map((d) => d * 2 ** -20);
    expect(pixelCenterDepth(depths, 0b0011, PERSPECTIVE)).toBe(
      1024.5 * 2 ** -20,
    );
    expect(pixelCenterDepth(depths, 0b1001, PERSPECTIVE)).toBe(
      1025.5 * 2 ** -20,
    );
    expect(pixelCenterDepth(depths, SAMPLE_0, PERSPECTIVE)).toBe(depths[0]);
    // Bit 0 counts whether it is set or not.
    expect(pixelCenterDepth(depths, 0, PERSPECTIVE)).toBe(depths[0]);
  });

  it("with sample 0 and the pair {0, 3}, is the affine depth at the center", () => {
    const depths = affine(2e-3, 3e-7, -5e-7);
    expect(
      Math.abs(pixelCenterDepth(depths, 0b1001, PERSPECTIVE) - 2e-3),
    ).toBeLessThan(1e-18);
  });

  it("never mixes the sky, an underlay and content", () => {
    // Feature 0 is both the sky (depth 0) and the bare ellipsoid (an underlay).
    const underlay = UNDERLAY_DEPTH / 2;
    expect(
      pixelCenterDepth([underlay, 0, 0, underlay], ALL_FOUR, PERSPECTIVE),
    ).toBe(underlay);
    expect(
      pixelCenterDepth(
        [0, underlay, underlay, underlay],
        ALL_FOUR,
        PERSPECTIVE,
      ),
    ).toBe(0);
    expect(
      pixelCenterDepth([2e-3, underlay, 2e-3, 0], ALL_FOUR, PERSPECTIVE),
    ).toBe(2e-3);
  });

  it("reads a pass's words; a 16-byte readback is sample 0 alone", () => {
    const words = new Uint32Array(8);
    const floats = new Float32Array(words.buffer);
    words[2] = ALL_FOUR;
    // On a plane: d0 + d3 = d1 + d2. Their mean is 1026.
    floats[1] = 1024 * 2 ** -20;
    floats[4] = 1025 * 2 ** -20;
    floats[5] = 1027 * 2 ** -20;
    floats[6] = 1028 * 2 ** -20;
    expect(pickedDepth(words, PERSPECTIVE)).toBe(1026 * 2 ** -20);
    expect(pickedDepth(words.slice(0, 4), PERSPECTIVE)).toBe(1024 * 2 ** -20);
  });

  it("puts the standard positions in two diagonal pairs about the center", () => {
    const [s0, s1, s2, s3] = SAMPLE_OFFSETS;
    for (const k of [0, 1]) {
      expect(s0![k]! + s3![k]!).toBe(0);
      expect(s1![k]! + s2![k]!).toBe(0);
    }
  });
});

/** Every way to put the four samples on the near or far side, not all on one. */
const sides = Array.from({ length: 14 }, (_, k) =>
  [0, 1, 2, 3].map((i) => ((k + 1) >> i) & 1),
);
/** Sample 0 with every other set of samples: four, three or two. */
const SUBSETS = [ALL_FOUR, 0b0111, 0b1011, 0b1101, 0b0011, 0b0101, 0b1001];

describe("pixelCenterDepth across a depth step inside one feature (CS-1464 review)", () => {
  // One ID is not one surface: a terrain tile's ridge over its valley, a
  // photogrammetry wall over the street. Reverse-Z depths near / distance,
  // rounded to float32, near 0.1 m.
  const depthAt = (distance: number) => Math.fround(0.1 / distance);
  const steps = [
    {
      near: 2000,
      far: 5000,
      what: "a ridge at 2000 m over a valley at 5000 m",
    },
    { near: 50, far: 80, what: "a wall at 50 m over a street at 80 m" },
  ];

  it.each(steps)(
    "$what, four samples on the feature: sample 0's depth, never a point between",
    ({ near, far }) => {
      for (const side of sides) {
        const depths = side.map((s) => depthAt(s ? far : near));
        expect(
          pixelCenterDepth(depths, ALL_FOUR, PERSPECTIVE),
          `sides ${side}`,
        ).toBe(depths[0]);
      }
    },
  );

  it.each(steps)(
    "$what, three or two samples on the feature: sample 0's depth",
    ({ near, far }) => {
      for (const side of sides) {
        const depths = side.map((s) => depthAt(s ? far : near));
        for (const same of [0b0111, 0b1011, 0b1101, 0b0011, 0b0101, 0b1001]) {
          const counted = [0, 1, 2, 3].filter((i) => (same >> i) & 1);
          if (counted.every((i) => side[i] === side[0])) {
            continue;
          }
          expect(
            pixelCenterDepth(depths, same, PERSPECTIVE),
            `sides ${side}, same ${same}`,
          ).toBe(depths[0]);
        }
      }
    },
  );

  it("a small step that leaves the four samples off one plane: sample 0's depth", () => {
    // 50 m over 50.02 m: one sample, or one diagonal pair, on the far side.
    // The fit would move the depth less than MAX_CORRECTION, so the
    // planarity check is what catches it.
    for (const side of [
      [0, 0, 0, 1],
      [0, 1, 0, 0],
      [1, 0, 0, 0],
      [0, 1, 1, 0],
      [1, 0, 0, 1],
    ]) {
      const depths = side.map((s) => depthAt(s ? 50.02 : 50));
      expect(
        pixelCenterDepth(depths, ALL_FOUR, PERSPECTIVE),
        `sides ${side}`,
      ).toBe(depths[0]);
    }
  });

  it("a step too small to tell from a steep surface moves the distance at most MAX_CORRECTION from sample 0's", () => {
    // 50 m over 50.02 m, split two and two by a straight edge: to the four
    // samples, a plane.
    const depths = [50, 50, 50.02, 50.02].map(depthAt);
    const center = pixelCenterDepth(depths, ALL_FOUR, PERSPECTIVE);
    expect(center).not.toBe(depths[0]);
    const s0 = lensDistance(PERSPECTIVE, depths[0]!);
    expect(
      Math.abs(lensDistance(PERSPECTIVE, center) - s0),
    ).toBeLessThanOrEqual(MAX_CORRECTION * s0);
  });

  it("a crease inside one feature: within 0.4 px of the steeper face's slope of the center's depth", () => {
    // Two faces meeting along a line near the pixel's center, as a ridge
    // (the nearer face shows: the greater reverse-Z depth) or a valley (the
    // lesser), the line through every direction and from 0.3 px one side of
    // the center to 0.3 px the other. Each face changes its depth by up to
    // a thousandth of itself a pixel: a surface turned about 60° at 50 m.
    //
    // This pins the bound, not the planarity check: it passes with the
    // check or without it. With the check, a crease leaves the four samples
    // off one plane and the pick falls back to sample 0 (worst 0.59 of the
    // 0.4 px bound here); without it, the mean of the four does better
    // (worst 0.37). The trade is fair: the check is what catches a step
    // across one sample or one diagonal pair, which the mean would put in
    // the air, and the fallback still keeps within the bound.
    const c = depthAt(50);
    const g = 1e-3 * c;
    const faces = [
      [g, 0.4 * g],
      [-0.7 * g, g],
    ] as const;
    const steeper = Math.max(...faces.map(([a, b]) => Math.hypot(a, b)));
    for (const ridge of [true, false]) {
      for (let turn = 0; turn < 12; turn++) {
        const angle = (turn * Math.PI) / 12;
        for (const offset of [-0.3, -0.1, 0, 0.05, 0.2, 0.3]) {
          // Both faces have depth c at the point `offset` along the line's
          // normal from the center.
          const nx = Math.cos(angle),
            ny = Math.sin(angle);
          const face = (
            [a, b]: readonly [number, number],
            u: number,
            v: number,
          ) => c + a * (u - offset * nx) + b * (v - offset * ny);
          const shown = (u: number, v: number) => {
            const f1 = face(faces[0], u, v),
              f2 = face(faces[1], u, v);
            return ridge ? Math.max(f1, f2) : Math.min(f1, f2);
          };
          const depths = SAMPLE_OFFSETS.map(([u, v]) =>
            Math.fround(shown(u, v)),
          );
          const error = Math.abs(
            pixelCenterDepth(depths, ALL_FOUR, PERSPECTIVE) - shown(0, 0),
          );
          expect(
            error,
            `ridge ${ridge}, turn ${turn}, offset ${offset}`,
          ).toBeLessThanOrEqual(0.4 * steeper + 4 * 2 ** -24 * c);
        }
      }
    }
  });
});

describe("pixelCenterDepth under an orthographic projection (CS-1464 re-check)", () => {
  // An orthographic's depth is affine in distance, (far − s) / (far − near),
  // not near / s, so a bound relative to the depth is no bound relative to
  // the distance. Near 0 m, far 10 km: a wall at 100 m over a street at
  // 130 m, split two and two, fits a depth at 115 m, which moves the depth
  // by less than 2⁻⁹ of itself but the distance by 15 m.
  const ortho = projectionFromOrthographic(
    { left: -96, right: 96, bottom: -54, top: 54 },
    0,
    10_000,
  );
  const lens = lensOf(ortho.matrix, ortho.near, ortho.far);
  const depthAt = (distance: number) => Math.fround(lensDepth(lens, distance));
  const distanceOf = (depth: number) => lensDistance(lens, depth);

  it("a wall at 100 m over a street at 130 m: within MAX_CORRECTION of sample 0's distance, every split", () => {
    const probe = [100, 100, 130, 130].map(depthAt);
    const mean = probe.reduce((a, b) => a + b) / 4;
    // What a guard in depth let through: 15 m in the air.
    expect(Math.abs(mean - probe[0]!)).toBeLessThanOrEqual(
      MAX_CORRECTION * probe[0]!,
    );
    expect(distanceOf(mean)).toBeCloseTo(115, 3);
    expect(pixelCenterDepth(probe, ALL_FOUR, lens)).toBe(probe[0]);
    for (const side of sides) {
      const depths = side.map((s) => depthAt(s ? 130 : 100));
      const s0 = distanceOf(depths[0]!);
      for (const same of SUBSETS) {
        const s = distanceOf(pixelCenterDepth(depths, same, lens));
        expect(
          Math.abs(s - s0),
          `sides ${side}, same ${same}`,
        ).toBeLessThanOrEqual(MAX_CORRECTION * s0);
      }
    }
  });

  it("a sloped surface: the distance at the center, not sample 0's", () => {
    // 100 m away, its distance changing 0.1 m a device pixel across and
    // 0.05 m down: sample 0 is about 0.03 m off the center's distance.
    const at = ([u, v]: readonly [number, number]) => 100 + 0.1 * u + 0.05 * v;
    const depths = SAMPLE_OFFSETS.map((o) => depthAt(at(o)));
    // float32 depths round to 2⁻²⁴ of themselves: here, of (far − s) in m.
    const precision = 4 * 2 ** -24 * (10_000 - 100);
    for (const same of [ALL_FOUR, 0b0111, 0b1011, 0b1101, 0b1001]) {
      const center = distanceOf(pixelCenterDepth(depths, same, lens));
      expect(Math.abs(center - 100), `same ${same}`).toBeLessThanOrEqual(
        precision,
      );
    }
    expect(Math.abs(distanceOf(depths[0]!) - 100)).toBeGreaterThan(0.02);
  });
});
