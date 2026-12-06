// The dolly between projections (CS-218): a field-of-view dolly about a
// focus plane that narrows a perspective into an orthographic view, or
// widens out of one, holding the focus plane's scale.
import { describe, expect, it } from "vitest";
import { Camera, projectToPixel } from "../packages/core/src/scene/Camera.ts";
import { ProjectionDolly } from "../packages/core/src/navigation/projectionDolly.ts";
import { projectionFromOrthographic } from "../packages/core/src/scene/projection.ts";

const SIZE = 1024;
const STEPS = 60;
/** tan(0.05°), the default narrowest field of view's half. */
const NARROW_TAN = Math.tan((0.05 * Math.PI) / 180);

function camera(): Camera {
  const c = new Camera();
  c.fov = Math.PI / 3;
  c.position.set([6_378_137 + 500, 0, 0]);
  c.direction.set([-1, 0, 0]);
  c.orient(Float64Array.of(0, 0, 1));
  return c;
}

/** A world point at offsets (x right, y up, s forward) from `origin` in `c`'s axes. */
function at(
  c: Camera,
  origin: ArrayLike<number>,
  x: number,
  y: number,
  s: number,
) {
  return Float64Array.from(
    [0, 1, 2],
    (i) => origin[i]! + c.right[i]! * x + c.up[i]! * y + c.direction[i]! * s,
  );
}

function pixel(c: Camera, point: ArrayLike<number>): [number, number] {
  const out = new Float64Array(2);
  projectToPixel(c.record(SIZE, SIZE, { name: "root" }, 0), point, out);
  return [out[0]!, out[1]!];
}

describe("perspective to orthographic", () => {
  it("a point on the focus plane stays within 0.01 px on every tick, and the camera backs away as the formula says", () => {
    const c = camera();
    const start = Float64Array.from(c.position);
    // A 60° view at 500 m: 577 m tall on the focus plane, kept at the end.
    const height = 2 * 500 * Math.tan(Math.PI / 6);
    const dolly = new ProjectionDolly(
      c,
      { orthographic: { height, near: 0, far: 1000 } },
      { aspect: 1, focusDistance: 500 },
    );
    const point = at(c, dolly.focus, 120, -200, 0);
    const before = pixel(c, point);
    for (let i = 0; i <= STEPS; i++) {
      const s = i / STEPS;
      dolly.apply(s);
      const now = pixel(c, point);
      expect(Math.abs(now[0] - before[0])).toBeLessThan(0.01);
      expect(Math.abs(now[1] - before[1])).toBeLessThan(0.01);
      if (i < STEPS) {
        // tan geometric toward tan(0.05°), the half height held: d = h / tan.
        const tan =
          Math.tan(Math.PI / 6) *
          Math.pow(NARROW_TAN / Math.tan(Math.PI / 6), s);
        expect(c.fovy(1) / 2).toBeCloseTo(Math.atan(tan), 12);
        const back = Math.hypot(
          ...[0, 1, 2].map((k) => c.position[k]! - dolly.focus[k]!),
        );
        // Meters from the focus at 6,378 km out: rounding near 10⁻¹² of it.
        expect(back / (height / 2 / tan)).toBeCloseTo(1, 9);
        expect(c.orthographic).toBeUndefined();
      }
    }
    // The end: the target's orthographic projection, where the dolly began.
    expect(c.orthographic).toEqual({ height, near: 0, far: 1000 });
    expect(Array.from(c.position)).toEqual(Array.from(start));
  });

  it("gives its focus as a copy, so its path can't be moved from outside", () => {
    const c = camera();
    const dolly = new ProjectionDolly(
      c,
      { orthographic: { height: 100, near: 0, far: 1000 } },
      { aspect: 1, focusDistance: 500 },
    );
    const focus = dolly.focus;
    focus[0] = 0;
    expect(dolly.focus[0]).toBe(6_378_137);
    expect(dolly.focus).not.toBe(dolly.focus);
    dolly.apply(0.5);
    // Still on the view's axis through the focus it was made with.
    expect(c.position[0]! - dolly.distanceAt(0.5)).toBeCloseTo(6_378_137, 6);
  });

  it("at the switch, a point one view height off the focus plane moves under 1 px", () => {
    const c = camera();
    const height = 400;
    const dolly = new ProjectionDolly(
      c,
      { orthographic: { height, near: -2000, far: 2000 } },
      { aspect: 1, focusDistance: 500 },
    );
    let worst = 0;
    for (const [x, y] of [
      [200, 200],
      [-200, 200],
      [200, -150],
      [0, 0],
    ] as const) {
      for (const off of [-height, height]) {
        const point = at(c, dolly.focus, x, y, off);
        dolly.apply(1 - 1e-12);
        const narrow = pixel(c, point);
        dolly.apply(1);
        const flat = pixel(c, point);
        worst = Math.max(
          worst,
          Math.abs(narrow[0] - flat[0]),
          Math.abs(narrow[1] - flat[1]),
        );
      }
    }
    expect(worst).toBeLessThan(1);
    expect(worst).toBeGreaterThan(0.5);
  });

  it("screen-space error is continuous: distance × 2 tan(fov / 2) on the focus plane holds within 1% across the switch", () => {
    const c = camera();
    const dolly = new ProjectionDolly(
      c,
      { orthographic: { height: 300, near: 0, far: 1000 } },
      { aspect: 1, focusDistance: 500 },
    );
    // The view's height on the focus plane, the screen-space error's
    // denominator there, runs geometrically from 577 m to 300 m.
    for (let i = 0; i < STEPS; i++) {
      const s = i / STEPS;
      dolly.apply(s);
      const product = dolly.distanceAt(s) * 2 * Math.tan(c.fovy(1) / 2);
      expect(product / (2 * dolly.halfHeightAt(s))).toBeCloseTo(1, 9);
    }
    dolly.apply(1 - 1e-9);
    const before = dolly.distanceAt(1 - 1e-9) * 2 * Math.tan(c.fovy(1) / 2);
    dolly.apply(1);
    expect(Math.abs(c.orthographic!.height / before - 1)).toBeLessThan(0.01);
  });
});

describe("orthographic to perspective", () => {
  it("mirrors it: the switch comes first, at the narrowest field of view, and the focus plane's scale holds", () => {
    const c = camera().setOrthographic({ height: 300, near: -100, far: 900 });
    const dolly = new ProjectionDolly(
      c,
      { fov: Math.PI / 3 },
      { aspect: 1, focusDistance: 400 },
    );
    const point = at(c, dolly.focus, 100, 50, 0);
    const before = pixel(c, point);
    dolly.apply(0);
    expect(c.orthographic).toEqual({ height: 300, near: -100, far: 900 });
    dolly.apply(1e-9);
    expect(c.orthographic).toBeUndefined();
    expect(Math.tan(c.fovy(1) / 2)).toBeCloseTo(NARROW_TAN, 10);
    for (let i = 1; i <= STEPS; i++) {
      dolly.apply(i / STEPS);
      const now = pixel(c, point);
      expect(Math.abs(now[0] - before[0])).toBeLessThan(0.01);
      expect(Math.abs(now[1] - before[1])).toBeLessThan(0.01);
    }
    // The end: the field of view asked for, 150 / tan(30°) m from the focus.
    expect(c.fov).toBe(Math.PI / 3);
    expect(dolly.distanceAt(1)).toBeCloseTo(150 / Math.tan(Math.PI / 6), 9);
    // Its near plane is the one it had before the orthographic projection.
    expect(c.near).toBe(0.1);
  });
});

describe("orthographic to orthographic", () => {
  it("runs the height geometrically, with no dolly", () => {
    const c = camera().setOrthographic({ height: 100, near: 0, far: 10 });
    const start = Float64Array.from(c.position);
    const dolly = new ProjectionDolly(
      c,
      { orthographic: { height: 400, near: -10, far: 30 } },
      { aspect: 1.5, focusDistance: 5 },
    );
    dolly.apply(0.5);
    expect(c.orthographic!.height).toBeCloseTo(200, 12);
    expect(c.orthographic!.near).toBeCloseTo(-5, 12);
    expect(c.orthographic!.far).toBeCloseTo(20, 12);
    expect(Array.from(c.position)).toEqual(Array.from(start));
    dolly.apply(1);
    expect(c.orthographic).toEqual({ height: 400, near: -10, far: 30 });
  });
});

describe("perspective to perspective", () => {
  it("is a dolly zoom: the focus plane's scale holds while the field of view changes", () => {
    const c = camera();
    const dolly = new ProjectionDolly(
      c,
      { fov: 0.2 },
      { aspect: 1.25, focusDistance: 300 },
    );
    const point = at(c, dolly.focus, -60, 40, 0);
    const before = pixel(c, point);
    for (let i = 0; i <= STEPS; i++) {
      dolly.apply(i / STEPS);
      const now = pixel(c, point);
      expect(Math.abs(now[0] - before[0])).toBeLessThan(0.01);
    }
    expect(c.fov).toBe(0.2);
  });
});

describe("the dolly refuses, naming what", () => {
  it("a focus distance, field of view or narrowest that can't be used", () => {
    expect(
      () =>
        new ProjectionDolly(
          camera(),
          { fov: 1 },
          { aspect: 1, focusDistance: 0 },
        ),
    ).toThrow(/the focus distance must be positive and finite/);
    expect(
      () =>
        new ProjectionDolly(
          camera(),
          { fov: NaN },
          { aspect: 1, focusDistance: 1 },
        ),
    ).toThrow(/the end's field of view must be between 0 and π/);
    expect(
      () =>
        new ProjectionDolly(
          camera(),
          { fov: 1 },
          { aspect: 1, focusDistance: 1, narrowest: 0 },
        ),
    ).toThrow(/the narrowest field of view must be between 0 and π/);
  });

  it("an orthographic end of height 0, before it starts", () => {
    const c = camera();
    expect(
      () =>
        new ProjectionDolly(
          c,
          { orthographic: { height: 0, near: 0, far: 1 } },
          { aspect: 1, focusDistance: 1 },
        ),
    ).toThrow(/the end's height must be a positive, finite number of meters/);
    expect(c.orthographic).toBeUndefined();
  });

  it("a start on a given matrix, and an s that is NaN", () => {
    const given = camera().setProjection(
      projectionFromOrthographic(
        { left: -1, right: 1, bottom: -1, top: 1 },
        0,
        10,
      ),
    );
    expect(
      () =>
        new ProjectionDolly(given, { fov: 1 }, { aspect: 1, focusDistance: 1 }),
    ).toThrow(/a given matrix \(setProjection\)/);
    const dolly = new ProjectionDolly(
      camera(),
      { fov: 1 },
      { aspect: 1, focusDistance: 1 },
    );
    expect(() => dolly.apply(NaN)).toThrow(/s is NaN/);
  });

  it("a viewport 0 px tall dollies as a square one, with no NaN", () => {
    const c = camera();
    new ProjectionDolly(
      c,
      { orthographic: { height: 10, near: 0, far: 100 } },
      { aspect: 0, focusDistance: 50 },
    ).apply(0.5);
    expect(Array.from(c.position).every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(c.fov)).toBe(true);
  });
});
