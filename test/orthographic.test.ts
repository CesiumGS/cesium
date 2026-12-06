// The orthographic camera (CS-218): an orthographic projection by its
// height on the camera record (CS-1117's general projective matrix), made
// for each view's aspect. Everything the engine derives from the matrix
// (rays, depth, planes, level of detail, picks) is CS-1117's and is tested
// there for a given orthographic matrix; this checks that
// `Camera.setOrthographic` gives that same matrix at every aspect, and
// what it does to the rest of the camera.
import { describe, expect, it } from "vitest";
import { Camera, projectToPixel } from "../packages/core/src/scene/Camera.ts";
import {
  lensDistance,
  lensDepth,
  pixelSizeAt,
  projectionFromOrthographic,
  projectionFromOrthographicHeight,
} from "../packages/core/src/scene/projection.ts";
import { alongRay } from "../packages/core/src/scene/pick.ts";
import { selectionLens } from "../packages/core/src/scene/tileSelection.ts";
import { BudgetedSelection } from "../packages/core/src/streaming/Budgeted.ts";
import {
  screenSpaceError,
  StepwiseSelection,
  type SelectionView,
} from "../packages/core/src/streaming/Stepwise.ts";
import {
  treeFromJson,
  type Tile,
} from "../packages/core/src/streaming/Tile.ts";

const ORTHO = { height: 500, near: 1, far: 1001 } as const;

function orthographicCamera(): Camera {
  const camera = new Camera();
  camera.position.set([6_378_137, 1000, -2000]);
  camera.direction.set([-1, 0, 0]);
  camera.orient(Float64Array.of(0, 0, 1));
  return camera.setOrthographic(ORTHO);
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

describe("projectionFromOrthographicHeight", () => {
  it("is projectionFromOrthographic of the extents the height and aspect give", () => {
    const made = projectionFromOrthographicHeight(500, 2, 1, 1001);
    const given = projectionFromOrthographic(
      { left: -500, right: 500, bottom: -250, top: 250 },
      1,
      1001,
    );
    expect(Array.from(made.matrix)).toEqual(Array.from(given.matrix));
    expect([made.near, made.far]).toEqual([1, 1001]);
  });

  it("maps depth linearly: 1 at near, 0 at far, 0.5 halfway; x at the half width to 1; w is 1", () => {
    const { matrix: m } = projectionFromOrthographicHeight(500, 2, 1, 1001);
    // View space looks down −z.
    const clip = (x: number, y: number, s: number) => [
      m[0]! * x + m[4]! * y - m[8]! * s + m[12]!,
      m[1]! * x + m[5]! * y - m[9]! * s + m[13]!,
      m[2]! * x + m[6]! * y - m[10]! * s + m[14]!,
      m[3]! * x + m[7]! * y - m[11]! * s + m[15]!,
    ];
    expect(clip(0, 0, 1)[2]).toBeCloseTo(1, 15);
    expect(clip(0, 0, 1001)[2]).toBeCloseTo(0, 15);
    expect(clip(0, 0, 501)[2]).toBeCloseTo(0.5, 15);
    expect(clip(500, 250, 7)[0]).toBe(1);
    expect(clip(500, 250, 7)[1]).toBe(1);
    expect(clip(500, 250, 7)[3]).toBe(1);
  });

  it("takes an aspect that isn't positive and finite (a viewport 0 px tall) as 1", () => {
    const square = projectionFromOrthographicHeight(10, 1, 0, 5).matrix;
    for (const aspect of [0, -1, NaN, Infinity]) {
      const m = projectionFromOrthographicHeight(10, aspect, 0, 5).matrix;
      expect(Array.from(m)).toEqual(Array.from(square));
      expect(m.every(Number.isFinite)).toBe(true);
    }
  });

  it("refuses a height of 0, NaN or Infinity, and planes that aren't finite with far beyond near, naming them", () => {
    for (const height of [0, -1, NaN, Infinity]) {
      expect(() => projectionFromOrthographicHeight(height, 1, 0, 1)).toThrow(
        /projectionFromOrthographicHeight: the height must be a positive, finite number of meters/,
      );
    }
    expect(() => projectionFromOrthographicHeight(1, 1, 5, 5)).toThrow(
      /near \(5\) must be finite and far \(5\) beyond it/,
    );
    expect(() => projectionFromOrthographicHeight(1, 1, 0, Infinity)).toThrow(
      /far must be finite/,
    );
  });
});

describe("Camera.setOrthographic", () => {
  it("projects through the orthographic matrix made for each view's aspect", () => {
    const camera = orthographicCamera();
    for (const aspect of [0.5, 1, 4 / 3, 2]) {
      const expected = projectionFromOrthographicHeight(500, aspect, 1, 1001);
      expect(
        Array.from(camera.projection(new Float64Array(16), aspect)),
      ).toEqual(Array.from(expected.matrix));
      // The same lens as the matrix given, so everything CS-1117 derives
      // from a given orthographic matrix holds.
      const given = new Camera().setProjection(expected);
      expect(camera.lens(aspect)).toEqual(given.lens(aspect));
      const planes = camera.frustumPlanes(new Float64Array(20), aspect);
      given.copyFrom(camera).setProjection(expected);
      expect(Array.from(planes)).toEqual(
        Array.from(given.frustumPlanes(new Float64Array(20), aspect)),
      );
    }
  });

  it("reports its height and planes, near and far, a field of view of 0 and no pinhole", () => {
    const camera = orthographicCamera();
    expect(camera.orthographic).toEqual(ORTHO);
    expect(Object.isFrozen(camera.orthographic)).toBe(true);
    expect([camera.near, camera.far]).toEqual([1, 1001]);
    expect(camera.fovy(1.5)).toBe(0);
    expect(camera.givenProjection).toBeUndefined();
    expect(camera.centered).toBe(false);
    expect(() => camera.intrinsics(400, 300)).toThrow(
      /an orthographic projection's rays are parallel/,
    );
  });

  it("records the matrix for the image's size", () => {
    const camera = orthographicCamera();
    const record = camera.record(800, 400, { name: "root" }, 0);
    expect(Array.from(record.projection.matrix)).toEqual(
      Array.from(projectionFromOrthographicHeight(500, 2, 1, 1001).matrix),
    );
    expect([record.projection.near, record.projection.far]).toEqual([1, 1001]);
  });

  it("casts one direction at every pixel, from origins across the view", () => {
    const camera = orthographicCamera();
    const aspect = 2;
    const center = new Float64Array(3),
      centerDirection = new Float64Array(3);
    camera.ray(0, 0, aspect, center, centerDirection);
    for (const [x, y] of [
      [1, 1],
      [-0.5, 0.25],
      [0.3, -1],
    ] as const) {
      const origin = new Float64Array(3),
        direction = new Float64Array(3);
      camera.ray(x, y, aspect, origin, direction);
      for (let i = 0; i < 3; i++) {
        expect(direction[i]).toBeCloseTo(camera.direction[i]!, 15);
        // Half extents 500 m across and 250 m up.
        expect(origin[i]! - center[i]!).toBeCloseTo(
          camera.right[i]! * x * 500 + camera.up[i]! * y * 250,
          6,
        );
      }
    }
  });

  it("round-trips a pixel through a point on its ray at any depth, the pixel not depending on depth", () => {
    const camera = orthographicCamera();
    const record = camera.record(1000, 500, { name: "root" }, 0);
    const lens = camera.lens(2);
    const pixel = new Float64Array(2);
    for (const depth of [0.999, 0.5, 0.01]) {
      const point = alongRay(camera, lens, 0.25, -0.5, depth);
      projectToPixel(record, point, pixel);
      expect(pixel[0]).toBeCloseTo(625, 6);
      expect(pixel[1]).toBeCloseTo(375, 6);
      // Linear depth: the distance along the view is far − depth × (far − near).
      expect(lensDistance(lens, depth)).toBeCloseTo(1001 - depth * 1000, 6);
      expect(lensDepth(lens, 1001 - depth * 1000)).toBeCloseTo(depth, 12);
    }
  });

  it("a pixel's size and a tile's screen-space error are the same at every distance", () => {
    const camera = new Camera().setOrthographic({
      height: 2048,
      near: -10,
      far: 2e7,
    });
    const projection = {
      matrix: camera.projection(new Float64Array(16), 1),
      near: camera.near,
      far: camera.far,
    };
    const view = { height: 1024, ...selectionLens(camera.lens(1)) };
    expect(view.noEyePoint).toBe(true);
    for (const distance of [1000, 1e7]) {
      // 2,048 m on 1,024 px.
      expect(pixelSizeAt(projection, distance, 1024)).toBeCloseTo(2, 12);
      // 16 m of error is 8 px.
      expect(screenSpaceError(16, distance, view)).toBeCloseTo(8, 12);
    }
    const square = new Camera().setOrthographic({
      height: 2000,
      near: 0,
      far: 10,
    });
    const squareProjection = {
      matrix: square.projection(new Float64Array(16), 1),
      near: 0,
      far: 10,
    };
    expect(pixelSizeAt(squareProjection, 5, 1024)).toBeCloseTo(1.953125, 12);
  });

  it("culls a sphere just outside its side planes, and keeps one touching", () => {
    const camera = orthographicCamera();
    const planes = camera.frustumPlanes(new Float64Array(20), 2);
    const keeps = (x: number, y: number, s: number, radius: number) => {
      const p = at(camera, x, y, s);
      const rel = [0, 1, 2].map((i) => p[i]! - camera.position[i]!);
      for (let i = 0; i < 20; i += 4) {
        const d =
          planes[i]! * rel[0]! +
          planes[i + 1]! * rel[1]! +
          planes[i + 2]! * rel[2]! +
          planes[i + 3]!;
        if (d < -radius) {
          return false;
        }
      }
      return true;
    };
    // The right edge is 500 m across at every distance.
    expect(keeps(510, 0, 300, 10.001)).toBe(true);
    expect(keeps(510, 0, 300, 9.999)).toBe(false);
    expect(keeps(0, 260, 900, 9.999)).toBe(false);
    expect(keeps(0, 260, 900, 10.001)).toBe(true);
  });

  it("is copied with the lens, and kept by copyFrom", () => {
    const camera = orthographicCamera();
    const copy = new Camera().copyFrom(camera);
    expect(copy.orthographic).toEqual(ORTHO);
    expect(Array.from(copy.projection(new Float64Array(16), 2))).toEqual(
      Array.from(camera.projection(new Float64Array(16), 2)),
    );
    const lens = new Camera().copyLens(camera);
    expect(lens.orthographic).toEqual(ORTHO);
  });

  it("the near plane sets its near plane, and the field of view's comes back with its own", () => {
    const camera = new Camera();
    camera.near = 0.5;
    camera.setOrthographic(ORTHO);
    camera.near = -20;
    expect(camera.orthographic).toEqual({ height: 500, near: -20, far: 1001 });
    expect(camera.near).toBe(-20);
    expect(() => (camera.near = 1001)).toThrow(/near \(1001\)/);
    camera.setOrthographic(undefined);
    expect([camera.near, camera.far]).toEqual([0.5, Infinity]);
    expect(camera.fovy(1)).toBeCloseTo(Math.PI / 3, 15);
  });

  it("is replaced by a field of view, intrinsics or a given matrix, and replaces a given matrix", () => {
    const camera = orthographicCamera();
    camera.fov = 1;
    expect(camera.orthographic).toBeUndefined();
    expect(camera.far).toBe(Infinity);
    camera.setOrthographic(ORTHO);
    camera.setIntrinsics({
      width: 4,
      height: 3,
      fx: 3,
      fy: 3,
      cx: 2,
      cy: 1.5,
    });
    expect(camera.orthographic).toBeUndefined();
    camera.setOrthographic(ORTHO);
    const given = projectionFromOrthographicHeight(10, 1, 0, 5);
    camera.setProjection(given);
    expect(camera.orthographic).toBeUndefined();
    expect(camera.far).toBe(5);
    camera.setOrthographic(ORTHO);
    expect(camera.givenProjection).toBeUndefined();
    expect(camera.far).toBe(1001);
  });

  it("undefined goes back to the field of view from a given projection too, with a near plane in front of the camera", () => {
    // A given orthographic matrix whose near plane is behind the camera:
    // setProjection makes it the camera's.
    const given = projectionFromOrthographicHeight(10, 1, -5, 5);
    const camera = new Camera();
    camera.fov = 1;
    camera.setProjection(given);
    expect(camera.near).toBe(-5);
    camera.setOrthographic(undefined);
    expect(camera.givenProjection).toBeUndefined();
    expect(camera.orthographic).toBeUndefined();
    expect([camera.near, camera.far]).toEqual([0.1, Infinity]);
    // The same through an orthographic projection in between.
    camera
      .setProjection(given)
      .setOrthographic(ORTHO)
      .setOrthographic(undefined);
    expect([camera.near, camera.far]).toEqual([0.1, Infinity]);
    // And through setProjection(undefined).
    camera.setProjection(given).setProjection(undefined);
    expect([camera.near, camera.far]).toEqual([0.1, Infinity]);
    expect(
      camera.projection(new Float64Array(16), 1).every(Number.isFinite),
    ).toBe(true);
    // A positive near plane is kept.
    camera.near = 3;
    camera.setOrthographic(ORTHO).setOrthographic(undefined);
    expect(camera.near).toBe(3);
  });

  it("bumps the version on every change", () => {
    const camera = new Camera();
    let seen = 0;
    camera.watch(() => seen++);
    camera.setOrthographic(ORTHO);
    camera.near = 0;
    camera.setOrthographic(undefined);
    expect(seen).toBe(3);
  });

  it("refuses a height of 0 or NaN, and planes that can't hold depth, naming them", () => {
    const camera = new Camera();
    for (const height of [0, NaN, -3, Infinity]) {
      expect(() => camera.setOrthographic({ height, near: 0, far: 1 })).toThrow(
        /setOrthographic: the height must be a positive, finite number of meters/,
      );
    }
    expect(() =>
      camera.setOrthographic({ height: 1, near: 0, far: Infinity }),
    ).toThrow(/setOrthographic: far must be finite/);
    expect(() =>
      camera.setOrthographic({ height: 1, near: 2, far: 1 }),
    ).toThrow(
      /setOrthographic: near \(2\) must be finite and far \(1\) beyond it/,
    );
    // Nothing changed.
    expect(camera.orthographic).toBeUndefined();
  });

  it("a viewport 0 px tall gives no NaN plane or ray", () => {
    const camera = orthographicCamera();
    for (const aspect of [0, NaN, Infinity]) {
      const planes = camera.frustumPlanes(new Float64Array(20), aspect);
      expect(planes.every(Number.isFinite)).toBe(true);
      const origin = new Float64Array(3),
        direction = new Float64Array(3);
      camera.ray(1, 1, aspect, origin, direction);
      expect([...origin, ...direction].every(Number.isFinite)).toBe(true);
    }
  });

  it("leaves a perspective camera's projection as it was before CS-218, number for number", () => {
    // Recorded from `Camera.projection` at the commit this branch started
    // from (84226572db), before the orthographic projection by its height.
    const recorded: [fov: number, aspect: number, near: number, m: number[]][] =
      [
        [
          Math.PI / 3,
          1.5,
          0.1,
          [
            1.7320508075688774, 0, 0, 0, 0, 2.598076211353316, 0, 0, 0, 0, 0,
            -1, 0, 0, 0.1, 0,
          ],
        ],
        [
          1,
          0.75,
          2,
          [
            2.4406502956166025, 0, 0, 0, 0, 1.830487721712452, 0, 0, 0, 0, 0,
            -1, 0, 0, 2, 0,
          ],
        ],
        [
          0.2,
          1,
          0.5,
          [
            9.966644423259238, 0, 0, 0, 0, 9.966644423259238, 0, 0, 0, 0, 0, -1,
            0, 0, 0.5, 0,
          ],
        ],
      ];
    for (const [fov, aspect, near, m] of recorded) {
      const camera = new Camera();
      camera.fov = fov;
      camera.near = near;
      expect(
        Array.from(camera.projection(new Float64Array(16), aspect)),
      ).toEqual(m);
      // And again after an orthographic projection comes and goes.
      camera.setOrthographic(ORTHO).setOrthographic(undefined);
      camera.fov = fov;
      expect(
        Array.from(camera.projection(new Float64Array(16), aspect)),
      ).toEqual(m);
    }
  });

  it("leaves a perspective camera's projection, planes and rays as they were after an orthographic one comes and goes", () => {
    const camera = new Camera();
    camera.fov = 1;
    const before = {
      projection: Array.from(camera.projection(new Float64Array(16), 1.5)),
      planes: Array.from(camera.frustumPlanes(new Float64Array(20), 1.5)),
      ray: Array.from(camera.rayDirection(0.3, -0.2, 1.5, new Float64Array(3))),
    };
    camera.setOrthographic(ORTHO).setOrthographic(undefined);
    expect(Array.from(camera.projection(new Float64Array(16), 1.5))).toEqual(
      before.projection,
    );
    expect(Array.from(camera.frustumPlanes(new Float64Array(20), 1.5))).toEqual(
      before.planes,
    );
    expect(
      Array.from(camera.rayDirection(0.3, -0.2, 1.5, new Float64Array(3))),
    ).toEqual(before.ray);
  });
});

// The plan's Task 14: a tile's screen-space error in an orthographic view is
// the same at every distance, so selection is too. Dynamic screen-space
// error (1.x's fog term) thickens with distance from one eye point, which
// an orthographic view hasn't got: its position is arbitrary along the view
// direction, so the term is off there, as in the globe's selections and in
// 1.x, which skips it for an orthographic frustum.
describe("selection in an orthographic view, with dynamic screen-space error on", () => {
  interface Json {
    geometricError: number;
    refine: "REPLACE";
    boundingVolume: { box: number[] };
    content: { uri: string };
    children?: Json[];
  }

  /** A box centered at (x, y, z), half sizes (hx, hy, hz), z up. */
  const box = (
    [x, y, z]: readonly number[],
    [hx, hy, hz]: readonly number[],
    error: number,
    children?: Json[],
  ): Json => ({
    geometricError: error,
    refine: "REPLACE",
    boundingVolume: { box: [x!, y!, z!, hx!, 0, 0, 0, hy!, 0, 0, 0, hz!] },
    content: { uri: "a.glb" },
    ...(children ? { children } : {}),
  });

  /**
   * A local tileset, z up, 1,000 m across and 100 m tall at the origin:
   * geometric errors 64 m, 32 m and 8 m on three levels, all loaded.
   */
  function tileset(): Tile {
    const child = (x: number) =>
      box([x, 0, 50], [250, 500, 50], 32, [
        box([x, -250, 50], [250, 250, 50], 8),
        box([x, 250, 50], [250, 250, 50], 8),
      ]);
    const tree = {
      warnings: new Set<string>(),
      tilesAdded: () => {},
    } as unknown as Parameters<typeof treeFromJson>[3];
    const root = treeFromJson(
      {
        asset: { version: "1.1" },
        geometricError: 128,
        root: box([0, 0, 50], [500, 500, 50], 64, [child(-250), child(250)]),
      },
      "https://tiles.test/t.json",
      undefined,
      tree,
    ).root;
    const ready = (tile: Tile): void => {
      tile.state = "ready";
      tile.bytes = 1000;
      tile.children.forEach(ready);
    };
    ready(root);
    return root;
  }

  /**
   * An orthographic view 1,024 m tall on 1,024 px, looking level along +y
   * from 10 m up, `back` meters before the tileset's near face: 1 m of
   * geometric error is 1 px at every distance.
   */
  function levelView(back: number): SelectionView {
    const camera = new Camera();
    camera.position.set([0, -500 - back, 10]);
    camera.direction.set([0, 1, 0]);
    camera.orient(Float64Array.of(0, 0, 1));
    camera.setOrthographic({ height: 1024, near: 0, far: back + 2000 });
    const planes = new Float64Array(24);
    camera.frustumPlanes(planes, 1);
    // Camera-relative to Earth-fixed planes, then the far plane.
    for (let k = 0; k < 5; k++) {
      planes[k * 4 + 3] =
        planes[k * 4 + 3]! -
        (planes[k * 4]! * camera.position[0]! +
          planes[k * 4 + 1]! * camera.position[1]! +
          planes[k * 4 + 2]! * camera.position[2]!);
    }
    planes.set([0, -1, 0, camera.far + camera.position[1]!], 20);
    return {
      id: 0,
      position: camera.position,
      direction: camera.direction,
      cartographic: { longitude: 0, latitude: 0, height: 10 },
      planes,
      height: 1024,
      pixelRatio: 1,
      lodExponent: 1,
      ...selectionLens(camera.lens(1)),
    } as SelectionView;
  }

  /** Each selected tile by its place in the tree ("0.1": the root's first child's second child). */
  function select(
    policy: StepwiseSelection,
    back: number,
  ): { selected: string[]; density: number } {
    const root = tileset();
    const index = (tile: Tile): string =>
      tile.parent
        ? `${index(tile.parent)}.${tile.parent.children.indexOf(tile)}`
        : "0";
    const view = levelView(back);
    expect(view.noEyePoint).toBe(true);
    const { selected } = policy.select(root, 128, view);
    return {
      selected: selected.map(index).sort(),
      density: (policy as unknown as { density: number }).density,
    };
  }

  for (const [name, make] of [
    ["Stepwise", () => new StepwiseSelection()],
    ["Budgeted", () => new BudgetedSelection()],
  ] as const) {
    it(`${name}: selects the same tiles 1 km and 100 km back, with no fog`, () => {
      const policy = make();
      expect(policy.dynamicScreenSpaceError).toBe(true);
      const near = select(policy, 1000);
      const far = select(make(), 100_000);
      // The 8 m leaves, at 8 px, under the 16 px limit; their 32 m parents
      // refine at either distance. A level view inside the tileset's height
      // falloff: with the fog term, 24 px would come off a tile's error
      // 100 km out, and the parents wouldn't refine there.
      expect(near.selected).toEqual(["0.0.0", "0.0.1", "0.1.0", "0.1.1"]);
      expect(far.selected).toEqual(near.selected);
      expect(near.density).toBe(0);
      expect(far.density).toBe(0);
    });
  }
});
