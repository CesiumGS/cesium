// fitBounds and fitPose (CS-218): a camera keeps its direction and moves
// back along it until the bounds are in view; an orthographic one also
// takes the height and planes that hold them.
import { describe, expect, it, vi } from "vitest";
import { Camera, projectToPixel } from "../packages/core/src/scene/Camera.ts";
import {
  fitBounds,
  fitPose,
  type FitBounds,
} from "../packages/core/src/navigation/fitBounds.ts";
import {
  projectionFromIntrinsics,
  projectionFromOrthographic,
} from "../packages/core/src/scene/projection.ts";

const WIDE = { width: 1600, height: 800 };
const NARROW = { width: 600, height: 900 };

function camera(): Camera {
  const c = new Camera();
  c.fov = Math.PI / 3;
  c.position.set([100, 200, 300]);
  c.direction.set([0.6, 0.8, 0]);
  c.orient(Float64Array.of(0, 0, 1));
  return c;
}

/** Pixels of `point` in a view of `size` (NaN behind the camera). */
function pixel(c: Camera, size: typeof WIDE, point: ArrayLike<number>) {
  const out = new Float64Array(2);
  const depth = projectToPixel(
    c.record(size.width, size.height, { name: "root" }, 0),
    point,
    out,
  );
  return { x: out[0]!, y: out[1]!, depth };
}

function corners(min: number[], max: number[]): number[][] {
  const out: number[][] = [];
  for (let c = 0; c < 8; c++) {
    out.push([
      c & 1 ? max[0]! : min[0]!,
      c & 2 ? max[1]! : min[1]!,
      c & 4 ? max[2]! : min[2]!,
    ]);
  }
  return out;
}

describe("fitBounds, through a field of view", () => {
  for (const size of [WIDE, NARROW]) {
    it(`a sphere touches 1 / margin of a ${size.width} × ${size.height} view in the tighter direction`, () => {
      const c = camera();
      const aspect = size.width / size.height;
      const direction = Array.from(c.direction),
        up = Array.from(c.up);
      fitBounds(c, { center: [5000, -3000, 700], radius: 250 }, { aspect });
      expect(Array.from(c.direction)).toEqual(direction);
      expect(Array.from(c.up)).toEqual(up);
      // The center on the view's axis, at its center.
      const center = pixel(c, size, [5000, -3000, 700]);
      expect(center.x).toBeCloseTo(size.width / 2, 6);
      expect(center.y).toBeCloseTo(size.height / 2, 6);
      // The sphere's silhouette: its angular radius is the tighter
      // half-angle's, shrunk by the margin (1.1).
      const distance = Math.hypot(
        ...[0, 1, 2].map((i) => [5000, -3000, 700][i]! - c.position[i]!),
      );
      const tanY = Math.tan(c.fovy(aspect) / 2),
        tanX = tanY * aspect;
      const tight = Math.min(tanX, tanY);
      const angular = Math.tan(Math.asin(250 / distance));
      expect(angular / (tight / 1.1)).toBeCloseTo(1, 2);
      expect(Math.abs(angular / (tight / 1.1) - 1)).toBeLessThan(0.01);
    });
  }

  it("a box's 8 corners all project inside the view", () => {
    for (const size of [WIDE, NARROW]) {
      const c = camera();
      const min = [-40, 10, -5],
        max = [60, 300, 45];
      fitBounds(c, { min, max }, { aspect: size.width / size.height });
      let touches = 0;
      for (const p of corners(min, max)) {
        const { x, y, depth } = pixel(c, size, p);
        expect(depth).toBeGreaterThan(c.near);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(size.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(size.height);
        // Some corner sits on the margin's edge: the fit is tight.
        const ndcX = Math.abs((2 * x) / size.width - 1),
          ndcY = Math.abs((2 * y) / size.height - 1);
        if (Math.abs(Math.max(ndcX, ndcY) - 1 / 1.1) < 1e-9) {
          touches++;
        }
      }
      expect(touches).toBeGreaterThan(0);
    }
  });

  it("follows an off-center principal point, keeping the bounds inside", () => {
    const c = camera();
    c.setIntrinsics({
      width: 800,
      height: 600,
      fx: 700,
      fy: 700,
      cx: 500,
      cy: 250,
    });
    const min = [0, 0, 0],
      max = [100, 100, 100];
    fitBounds(c, { min, max }, { aspect: 800 / 600, margin: 1 });
    for (const p of corners(min, max)) {
      const { x, y } = pixel(c, { width: 800, height: 600 }, p);
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(x).toBeLessThanOrEqual(800 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(600 + 1e-9);
    }
  });

  it("a box seen end on (a segment along the view) sits just past the near plane", () => {
    const c = camera();
    c.direction.set([1, 0, 0]);
    c.orient(Float64Array.of(0, 0, 1));
    fitBounds(c, { min: [0, 5, 7], max: [10, 5, 7] }, { aspect: 2 });
    // The near end on the near plane, the center on the view's axis.
    expect(c.position[0]).toBeCloseTo(-c.near, 12);
    expect([c.position[1], c.position[2]]).toEqual([5, 7]);
    const { x, y } = pixel(c, WIDE, [10, 5, 7]);
    expect(x).toBeCloseTo(WIDE.width / 2, 6);
    expect(y).toBeCloseTo(WIDE.height / 2, 6);
  });

  it("a radius of 0, or a box of no size, is fitted as 1 m", () => {
    const one = fitPose(
      camera(),
      { center: [1, 2, 3], radius: 1 },
      { aspect: 2 },
    );
    const zero = fitPose(
      camera(),
      { center: [1, 2, 3], radius: 0 },
      { aspect: 2 },
    );
    const point = fitPose(
      camera(),
      { min: [1, 2, 3], max: [1, 2, 3] },
      { aspect: 2 },
    );
    expect(Array.from(zero.position)).toEqual(Array.from(one.position));
    expect(Array.from(point.position)).toEqual(Array.from(one.position));
  });

  it("fitPose leaves the camera as it was", () => {
    const c = camera();
    const version = c.version;
    const before = Array.from(c.position);
    fitPose(c, { center: [0, 0, 0], radius: 10 }, { aspect: 1 });
    expect(Array.from(c.position)).toEqual(before);
    expect(c.version).toBe(version);
  });
});

describe("fitBounds, orthographic", () => {
  it("sets the height and planes so the box is inside and nothing is clipped", () => {
    for (const size of [WIDE, NARROW]) {
      const c = camera().setOrthographic({ height: 1, near: 0, far: 1 });
      const aspect = size.width / size.height;
      const min = [-40, 10, -5],
        max = [60, 300, 45];
      fitBounds(c, { min, max }, { aspect });
      const ortho = c.orthographic!;
      expect(ortho.height).toBeGreaterThan(0);
      for (const p of corners(min, max)) {
        const { x, y, depth } = pixel(c, size, p);
        expect(depth).toBeGreaterThan(ortho.near);
        expect(depth).toBeLessThan(ortho.far);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(size.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(size.height);
      }
    }
  });

  it("a sphere's height is twice its radius times the margin, in the tighter direction", () => {
    const wide = camera().setOrthographic({ height: 1, near: 0, far: 1 });
    fitBounds(wide, { center: [0, 0, 0], radius: 50 }, { aspect: 2 });
    expect(wide.orthographic!.height).toBeCloseTo(110, 12);
    const narrow = camera().setOrthographic({ height: 1, near: 0, far: 1 });
    fitBounds(narrow, { center: [0, 0, 0], radius: 50 }, { aspect: 0.5 });
    expect(narrow.orthographic!.height).toBeCloseTo(220, 12);
    // Its depth: in front of the sphere by the margin, behind it as much.
    expect(narrow.orthographic!.far).toBeGreaterThan(100);
  });

  it("a box of no size gets a 1 m view, not a height of 0", () => {
    const c = camera().setOrthographic({ height: 1, near: 0, far: 1 });
    fitBounds(c, { min: [0, 0, 0], max: [0, 0, 0] }, { aspect: 1 });
    expect(c.orthographic!.height).toBeCloseTo(2.2, 12);
  });

  it("a box seen end on (a segment along the view) gets a 1 m view, and its depth", () => {
    // Looking along +x: the box is 10 m deep along the view and nothing
    // across it.
    const c = camera().setOrthographic({ height: 1, near: 0, far: 1 });
    c.direction.set([1, 0, 0]);
    c.orient(Float64Array.of(0, 0, 1));
    fitBounds(c, { min: [0, 5, 7], max: [10, 5, 7] }, { aspect: 1 });
    const ortho = c.orthographic!;
    expect(ortho.height).toBeCloseTo(2.2, 12);
    // On the view's axis, and both ends inside the planes.
    for (const end of [
      [0, 5, 7],
      [10, 5, 7],
    ]) {
      const { x, y, depth } = pixel(c, WIDE, end);
      expect(x).toBeCloseTo(WIDE.width / 2, 6);
      expect(y).toBeCloseTo(WIDE.height / 2, 6);
      expect(depth).toBeGreaterThan(ortho.near);
      expect(depth).toBeLessThan(ortho.far);
    }
  });
});

describe("fitBounds refuses, naming what", () => {
  const bad: [string, FitBounds, RegExp][] = [
    [
      "an empty box",
      { min: [1, 0, 0], max: [0, 1, 1] },
      /the bounds are empty/,
    ],
    [
      "a NaN corner",
      { min: [0, NaN, 0], max: [1, 1, 1] },
      /min must be three finite numbers/,
    ],
    [
      "an infinite center",
      { center: [Infinity, 0, 0], radius: 1 },
      /center must be three finite numbers/,
    ],
    [
      "a short center",
      { center: [0, 0], radius: 1 },
      /center must be three finite numbers/,
    ],
    [
      "a negative radius",
      { center: [0, 0, 0], radius: -1 },
      /radius must be finite and not negative/,
    ],
    [
      "a NaN radius",
      { center: [0, 0, 0], radius: NaN },
      /radius must be finite and not negative/,
    ],
  ];
  for (const [name, bounds, why] of bad) {
    it(name, () => {
      const c = camera();
      const before = Array.from(c.position);
      expect(() => fitBounds(c, bounds, { aspect: 1 })).toThrow(why);
      expect(Array.from(c.position)).toEqual(before);
    });
  }

  it("a margin that isn't positive and finite", () => {
    for (const margin of [0, -1, NaN, Infinity]) {
      expect(() =>
        fitBounds(
          camera(),
          { center: [0, 0, 0], radius: 1 },
          { aspect: 1, margin },
        ),
      ).toThrow(/the margin must be positive and finite/);
    }
  });

  it("a given projection whose rays don't meet at the camera's position", () => {
    const c = camera().setProjection(
      projectionFromOrthographic(
        { left: -1, right: 1, bottom: -1, top: 1 },
        0,
        10,
      ),
    );
    expect(() =>
      fitBounds(c, { center: [0, 0, 0], radius: 1 }, { aspect: 1 }),
    ).toThrow(/give it an orthographic one by its height \(setOrthographic\)/);
  });

  it("a given pinhole whose finite far plane would clip the fitted bounds", () => {
    const pinhole = (far: number) =>
      camera().setProjection(
        projectionFromIntrinsics(
          { width: 800, height: 600, fx: 700, fy: 700, cx: 400, cy: 300 },
          0.5,
          far,
        ),
      );
    // A 100 m sphere fits about 230 m out at this view: its far side is
    // past a 200 m far plane, and inside a 1 km one.
    const sphere = { center: [0, 0, 0], radius: 100 };
    const c = pinhole(200);
    const before = Array.from(c.position);
    expect(() => fitBounds(c, sphere, { aspect: 800 / 600 })).toThrow(
      /fitBounds: the fitted bounds reach .* m along the view, past the given projection's far plane \(200 m\)/,
    );
    expect(Array.from(c.position)).toEqual(before);
    expect(() =>
      fitBounds(pinhole(1000), sphere, { aspect: 800 / 600 }),
    ).not.toThrow();
    // A box's far corner counts too.
    expect(() =>
      fitBounds(
        pinhole(200),
        { min: [-100, -100, -100], max: [100, 100, 100] },
        { aspect: 800 / 600 },
      ),
    ).toThrow(/past the given projection's far plane \(200 m\)/);
  });

  it("passes on what the camera throws that isn't its refusal of a projection", () => {
    const c = camera();
    vi.spyOn(c, "intrinsics").mockImplementation(() => {
      throw new TypeError("not a refusal");
    });
    expect(() =>
      fitBounds(c, { center: [0, 0, 0], radius: 1 }, { aspect: 1 }),
    ).toThrow(TypeError);
  });

  it("a viewport 0 px tall fits as a square one, with no NaN", () => {
    const pose = fitPose(
      camera(),
      { center: [0, 0, 0], radius: 5 },
      { aspect: NaN },
    );
    const square = fitPose(
      camera(),
      { center: [0, 0, 0], radius: 5 },
      { aspect: 1 },
    );
    expect(Array.from(pose.position)).toEqual(Array.from(square.position));
  });
});
