// The body as an occluder under a curvilinear map (globe/bodyOccluder.ts): the drawn
// terrain's own bounds make the occluder, so it holds for any map that can
// carry points.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import {
  BodyOccluder,
  keepOfEdge,
} from "../packages/core/src/globe/bodyOccluder.ts";
import { flatTerrainHeights } from "../packages/core/src/globe/quantizedMesh.ts";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import type { SelectionView } from "../packages/core/src/streaming/Stepwise.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import type { TileCurvilinearMap } from "../packages/core/src/streaming/tileCurvilinearMap.ts";
import {
  regionFromJson,
  sphereFromObb,
  type TileVolume,
} from "../packages/core/src/streaming/volumes.ts";

const wgs84 = Ellipsoid.WGS84;

/**
 * A vertical exaggeration as a map of points, with nothing declared of it;
 * with `heights`, also as a height profile (`heightRange`, which the floor
 * draws its lowest surface through).
 */
function curvilinearMapOf(
  factor: number,
  { heights = false } = {},
): TileCurvilinearMap {
  const map = (p: ArrayLike<number>, scale: number): number[] => {
    const c = wgs84.cartesianToCartographic(
      Float64Array.of(p[0]!, p[1]!, p[2]!),
      { longitude: 0, latitude: 0, height: 0 },
    )!;
    const q = wgs84.cartographicToCartesian(
      { ...c, height: c.height * (1 + scale * (factor - 1)) },
      new Float64Array(3),
    );
    return [q[0]!, q[1]!, q[2]!];
  };
  return {
    version: 1,
    scaleVersion: 0,
    fitVersion: 0,
    bounds(points) {
      const images: number[][] = [];
      for (let i = 0; i < points.length; i += 3) {
        images.push(map([points[i]!, points[i + 1]!, points[i + 2]!], 1));
      }
      const center = [0, 1, 2].map(
        (a) => images.reduce((s, q) => s + q[a]!, 0) / images.length,
      );
      const radius = Math.max(
        ...images.map((q) =>
          Math.hypot(
            q[0]! - center[0]!,
            q[1]! - center[1]!,
            q[2]! - center[2]!,
          ),
        ),
      );
      return {
        center: center as never,
        radius,
        sigmaMin: 1,
        sigmaMax: factor,
        secondDerivative: 0,
      };
    },
    fitError: () => 0,
    ...(heights && {
      heightRange: (min: number, max: number) => ({
        min: min * factor,
        max: max * factor,
        sigmaMax: factor,
        slopeMax: factor,
      }),
    }),
    images(points) {
      const at = new Float64Array(points.length);
      const delta = new Float64Array(points.length);
      for (let i = 0; i < points.length; i += 3) {
        const p = [points[i]!, points[i + 1]!, points[i + 2]!];
        const a = map(p, 1);
        at.set(a, i);
        delta.set([0, 0, 0], i);
      }
      return { at, delta, span: 0 };
    },
  };
}

function tileOf(west: number, east: number, height: number, level = 12): Tile {
  const region = regionFromJson([west, -0.01, east, 0.01, height, height]);
  const heights = flatTerrainHeights(33);
  heights.minimumHeight = height;
  heights.maximumHeight = height;
  return {
    volume: { kind: "region", region, sphere: sphereFromObb(region.obb) },
    children: [],
    fillFromParent: false,
    globe: {
      level,
      rectangle: { west, south: -0.01, east, north: 0.01 },
      heights,
      refit: { levelError: 10 },
    },
  } as unknown as Tile;
}

function regionVolume(west: number, east: number, lo: number, hi: number) {
  const region = regionFromJson([west, -0.0005, east, 0.0005, lo, hi]);
  return {
    kind: "region",
    region,
    sphere: sphereFromObb(region.obb),
  } as TileVolume;
}

function setup(basin = false, enabled = true) {
  const near = tileOf(-0.02, 0.02, 0);
  const far = tileOf(2, 2.04, basin ? -5000 : 0);
  const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
  const root = {
    volume: { kind: "region", region: world, sphere: sphereFromObb(world.obb) },
    children: [near, far],
  } as unknown as Tile;
  const occluder = new BodyOccluder({
    root,
    flat: false,
    enabled: () => enabled,
    budgetMs: Infinity,
  });
  const camera = wgs84.cartographicToCartesian(
    { longitude: 0, latitude: 0, height: 10 },
    new Float64Array(3),
  );
  const view = {
    id: 1,
    position: camera,
    curvilinearMap: curvilinearMapOf(10),
  } as unknown as SelectionView;
  occluder.prepare(view);
  return { occluder, view, camera };
}

describe("the body as an occluder", () => {
  it("hides a tile beyond the drawn horizon and keeps one just over it, by drawn heights", () => {
    const { occluder, view } = setup();
    // Volumes are as drawn: 1000 m peaks ×10 stand 10 km, visible out to about 0.058 rad.
    const beyond = regionVolume(0.2, 0.2005, 0, 10000);
    const over = regionVolume(0.04, 0.0405, 0, 10000);
    const under = regionVolume(0.0, 0.0005, 0, 10000);
    expect(occluder.hidden(beyond, view)).toBe(true);
    expect(occluder.hidden(over, view)).toBe(false);
    expect(occluder.hidden(under, view)).toBe(false);
    // Without the exaggeration these peaks (1000 m, visible to 0.02 rad) would be hidden at 0.04.
    const tall = regionVolume(0.04, 0.0405, 9000, 10000);
    expect(occluder.hidden(tall, view)).toBe(false);
  });

  it("is not shrunk by a deep basin far from the camera", () => {
    const flat = setup(false);
    const basin = setup(true);
    expect(basin.occluder.scaleFor(basin.view)).toBeCloseTo(
      flat.occluder.scaleFor(flat.view)!,
      9,
    );
    const volume = regionVolume(0.2, 0.2005, 0, 10000);
    expect(basin.occluder.hidden(volume, basin.view)).toBe(true);
  });

  it("is off while the globe has regions, or without a map, or with the camera under the surface", () => {
    const off = setup(false, false);
    expect(
      off.occluder.hidden(regionVolume(0.2, 0.2005, 0, 10000), off.view),
    ).toBe(false);
    const { occluder, view } = setup();
    const unmapped = {
      ...view,
      curvilinearMap: { ...view.curvilinearMap!, images: undefined },
    };
    occluder.prepare(unmapped as SelectionView);
    expect(
      occluder.hidden(
        regionVolume(0.2, 0.2005, 0, 10000),
        unmapped as SelectionView,
      ),
    ).toBe(false);
    const under = {
      ...view,
      id: 2,
      position: wgs84.cartographicToCartesian(
        { longitude: 0, latitude: 0, height: -3000 },
        new Float64Array(3),
      ),
    } as SelectionView;
    occluder.prepare(under);
    expect(occluder.hidden(regionVolume(0.2, 0.2005, 0, 10000), under)).toBe(
      false,
    );
  });

  it("never lies above a fine tile that dips below its coarse ancestor's mesh by up to the ancestor's error", () => {
    const error = 500;
    const ancestor = tileOf(-0.02, 0.02, 0, 8);
    (ancestor.globe as { refit?: unknown }).refit = { levelError: error };
    const child = tileOf(-0.01, 0.0, 0, 9);
    (child.globe as { heights?: unknown }).heights = undefined;
    (child as { parent?: Tile }).parent = ancestor;
    const fill = (): Tile =>
      ({ ...tileOf(0, 0.01, 0, 9), fillFromParent: true }) as Tile;
    (ancestor as { children: Tile[] }).children = [
      child,
      fill(),
      fill(),
      fill(),
    ];
    const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
    const root = {
      volume: {
        kind: "region",
        region: world,
        sphere: sphereFromObb(world.obb),
      },
      children: [ancestor],
    } as unknown as Tile;
    (ancestor as { parent?: Tile }).parent = root;
    const occluder = new BodyOccluder({
      root,
      flat: false,
      enabled: () => true,
      budgetMs: Infinity,
    });
    const camera = wgs84.cartographicToCartesian(
      { longitude: 0, latitude: 0, height: 10 },
      new Float64Array(3),
    );
    const view = {
      id: 1,
      position: camera,
      curvilinearMap: curvilinearMapOf(10),
    } as unknown as SelectionView;
    occluder.prepare(view);
    const s = occluder.scaleFor(view)!;
    // The fine surface at -error m, drawn ×10: its scaled norm is no less than s.
    const dipped = wgs84.cartographicToCartesian(
      { longitude: 0, latitude: 0, height: -error * 10 },
      new Float64Array(3),
    );
    const norm = Math.hypot(
      dipped[0]! / wgs84.radii[0]!,
      dipped[1]! / wgs84.radii[1]!,
      dipped[2]! / wgs84.radii[2]!,
    );
    expect(s).toBeLessThanOrEqual(norm);
  });

  it("is not zeroed by an unloaded subtree once its root-level ancestor is loaded", () => {
    const top = tileOf(-0.02, 0.02, 0, 0);
    (top.globe as { refit?: unknown }).refit = { levelError: 100 };
    const kids = [0, 1, 2, 3].map((i) => {
      const k = tileOf(-0.02 + i * 0.01, -0.01 + i * 0.01, 0, 1);
      (k.globe as { heights?: unknown }).heights = undefined;
      (k as { parent?: Tile }).parent = top;
      return k;
    });
    (top as { children: Tile[] }).children = kids;
    const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
    const root = {
      volume: {
        kind: "region",
        region: world,
        sphere: sphereFromObb(world.obb),
      },
      children: [top],
    } as unknown as Tile;
    (top as { parent?: Tile }).parent = root;
    const occluder = new BodyOccluder({
      root,
      flat: false,
      enabled: () => true,
      budgetMs: Infinity,
    });
    const view = {
      id: 1,
      position: wgs84.cartographicToCartesian(
        { longitude: 0, latitude: 0, height: 10 },
        new Float64Array(3),
      ),
      curvilinearMap: curvilinearMapOf(10),
    } as unknown as SelectionView;
    occluder.prepare(view);
    expect(occluder.scaleFor(view)).toBeGreaterThan(0);
  });

  it("finds the largest sound radius: it satisfies the condition and no larger one within the tolerance does", () => {
    // A level-12 tile under the camera at the surface, and a deep basin
    // (-5000 m, drawn -50 km) beside it, within the camera's reach.
    const near = tileOf(-0.02, 0.02, 0);
    const basin = tileOf(0.02, 0.06, -5000);
    const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
    const root = {
      volume: {
        kind: "region",
        region: world,
        sphere: sphereFromObb(world.obb),
      },
      children: [near, basin],
    } as unknown as Tile;
    const occluder = new BodyOccluder({
      root,
      flat: false,
      enabled: () => true,
      budgetMs: Infinity,
    });
    const view = {
      id: 1,
      position: wgs84.cartographicToCartesian(
        { longitude: 0, latitude: 0, height: 10 },
        new Float64Array(3),
      ),
      curvilinearMap: curvilinearMapOf(10),
    } as unknown as SelectionView;
    occluder.prepare(view);
    const s = occluder.scaleFor(view)!;
    const floor = (6378137 - 50000) / 6378137;
    // The basin lies in the cap of every radius above its own floor, so the
    // radius can't pass it: sound (at most the basin's floor), and maximal.
    expect(s).toBeLessThanOrEqual(floor + 1e-9);
    expect(s).toBeGreaterThan(floor - 3e-4);
  });

  it("offers its shape for a depth pyramid", () => {
    const { occluder, view } = setup();
    const shape = occluder.shape(view)!;
    expect(shape.radii[0]).toBeLessThanOrEqual(6378137);
    expect(shape.radii[0]).toBeGreaterThan(6378137 * 0.999);
  });

  describe("on the apply phase's slices", () => {
    interface Sliced {
      jobs?: Jobs;
      budgetMs?: number;
      wake?: () => void;
      report?: (error: unknown) => void;
      map?: TileCurvilinearMap;
      /** What the tiles were made from (a change starts a new walk); absent: every completed walk starts another. */
      signature?: () => number;
      /** The tiles unloaded so far (a change drops the scale). */
      unloads?: () => number;
      /** The body's stated terrain, for the floor (with a map that draws heights). */
      floor?: { min: number; max: number };
    }
    /** The scene of `setup`, a basin beside the camera, with the walk on `jobs`. */
    function sliced(o: Sliced = {}) {
      const near = tileOf(-0.02, 0.02, 0);
      const basin = tileOf(0.02, 0.06, -5000);
      const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
      const root = {
        volume: {
          kind: "region",
          region: world,
          sphere: sphereFromObb(world.obb),
        },
        children: [near, basin],
      } as unknown as Tile;
      const occluder = new BodyOccluder({
        root,
        flat: false,
        enabled: () => true,
        // Outside the apply phase only: a call's own budget.
        budgetMs: o.budgetMs ?? Infinity,
        jobs: o.jobs,
        wake: o.wake,
        report: o.report,
        signature: o.signature,
        unloads: o.unloads,
        ...(o.floor && { floor: o.floor }),
      });
      const at = (longitude: number, id = 1): SelectionView =>
        ({
          id,
          position: wgs84.cartographicToCartesian(
            { longitude, latitude: 0, height: 10 },
            new Float64Array(3),
          ),
          curvilinearMap: o.map ?? curvilinearMapOf(10),
        }) as unknown as SelectionView;
      return { occluder, at, basin, near, root };
    }
    /** The scale the walk ends with when a call runs it whole. */
    /** The basin's floor moved to `height` m: newly loaded heights for it. */
    const raise = (basin: Tile, height: number) => {
      const heights = flatTerrainHeights(33);
      heights.minimumHeight = height;
      heights.maximumHeight = height;
      (basin.globe as { heights: unknown }).heights = heights;
    };
    /** The scale a fresh occluder's walk ends with, run whole by one call, with the basin's floor at `height` m (default -5000). */
    const inline = (longitude: number, height?: number) => {
      const { occluder, at, basin } = sliced();
      if (height !== undefined) {
        raise(basin, height);
      }
      occluder.prepare(at(longitude));
      return occluder.scaleFor(at(longitude))!;
    };
    const phased = () => {
      const jobs = new Jobs({ size: 1, post: () => {} });
      jobs.phased = true;
      return jobs;
    };
    /** Each read of the clock moves it 0.2 ms: how far a walk gets in a phase is the same on every run, and small. */
    const fakeClock = () => {
      let clock = 0;
      vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.2));
    };
    afterEach(() => {
      vi.restoreAllMocks();
    });
    /** Apply phases until no slice waits (at most `most`); how many ran. */
    const drain = (jobs: Jobs, budgetMs = 0, most = 1000) => {
      let phases = 0;
      while (jobs.waiting > 0 && phases < most) {
        jobs.apply(budgetMs);
        phases++;
      }
      return phases;
    };

    it("takes slices of the apply phase and ends with the scale it had inline", () => {
      const expected = inline(0);
      fakeClock();
      const jobs = phased();
      const { occluder, at } = sliced({ jobs });
      occluder.prepare(at(0));
      // Nothing is made until the apply phase runs.
      expect(occluder.scaleFor(at(0))).toBeUndefined();
      expect(jobs.stats.slicing).toBe(1);
      // A spent budget: each phase runs only the walk's floor.
      expect(drain(jobs)).toBeGreaterThan(1);
      expect(jobs.stats.slicing).toBe(0);
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBe(expected);
    });

    it("uses no scale from a walk before it completes", () => {
      const expected = inline(0);
      fakeClock();
      const jobs = phased();
      const { occluder, at } = sliced({ jobs });
      occluder.prepare(at(0));
      let phases = 0;
      for (; phases < 1000 && jobs.waiting > 0; phases++) {
        jobs.apply(0);
        occluder.prepare(at(0));
        if (jobs.waiting > 0) {
          expect(occluder.scaleFor(at(0))).toBeUndefined();
        }
      }
      expect(phases).toBeGreaterThan(1);
      expect(occluder.scaleFor(at(0))).toBe(expected);
    });

    describe("on a fake clock", () => {
      /** A leaf under the camera with only a nominal refit, and its four children, to appear later 200 km lower (drawn 2000 km lower), over a body whose stated terrain reaches 250 km down. */
      function canyon() {
        const leaf = tileOf(-0.02, 0.02, 0, 10);
        (leaf.globe as { refit: unknown }).refit = { levelError: 170_000 };
        const world = regionFromJson([
          -Math.PI,
          -1.5,
          Math.PI,
          1.5,
          -1000,
          9000,
        ]);
        const root = {
          volume: {
            kind: "region",
            region: world,
            sphere: sphereFromObb(world.obb),
          },
          children: [leaf],
        } as unknown as Tile;
        (leaf as { parent?: Tile }).parent = root;
        const children = [0, 1, 2, 3].map((i) => {
          const child = tileOf(
            -0.02 + i * 0.01,
            -0.01 + i * 0.01,
            -200_000,
            11,
          );
          (child.globe as { refit: unknown }).refit = { levelError: 85_000 };
          (child as { parent?: Tile }).parent = leaf;
          return child;
        });
        let tiles = 1;
        const jobs = phased();
        const occluder = new BodyOccluder({
          root,
          flat: false,
          enabled: () => true,
          jobs,
          signature: () => tiles,
          floor: { min: -250_000, max: 9000 },
        });
        const view = {
          id: 1,
          position: wgs84.cartographicToCartesian(
            { longitude: 0, latitude: 0, height: 10 },
            new Float64Array(3),
          ),
          curvilinearMap: curvilinearMapOf(10, { heights: true }),
        } as unknown as SelectionView;
        const refine = () => {
          (leaf as { children: Tile[] }).children = children;
          tiles = 2;
        };
        // The canyon floor, in scaled units (about 0.686); a tile at the
        // surface 0.3 rad out is in plain sight over it, and a ball above
        // about 0.99 would hide it.
        const floor = (6378137 - 2_000_000) / 6378137;
        const past = regionVolume(0.3, 0.3005, 0, 0);
        const tick = () => {
          occluder.prepare(view);
          const s = occluder.scaleFor(view);
          jobs.apply(0.05);
          return s;
        };
        const best = () =>
          (
            occluder as unknown as {
              states: Map<number, { job?: { best?: { s: number } } }>;
            }
          ).states.get(view.id)?.job?.best?.s;
        return { occluder, view, jobs, refine, floor, past, tick, best };
      }

      it("stays sound when a canyon its mesh misses loads in under a running walk", () => {
        fakeClock();
        const { occluder, view, jobs, refine, floor, past, tick, best } =
          canyon();
        let refined = false;
        for (let t = 0; t < 20000 && (t < 2 || jobs.waiting > 0); t++) {
          const s = tick();
          if (refined) {
            expect(s!).toBeLessThanOrEqual(floor);
          }
          expect(occluder.hidden(past, view)).toBe(false);
          // Once the walk's own (unused) best stands above the canyon floor.
          if (!refined && (best() ?? 0) > floor + 0.01) {
            refine();
            refined = true;
          }
        }
        expect(refined).toBe(true);
        // That walk didn't settle (the tiles under its cap changed); the next,
        // over the canyon, does, at or below its floor.
        for (let t = 0; t < 20000 && (t === 0 || jobs.waiting > 0); t++) {
          expect(tick()!).toBeLessThanOrEqual(floor);
          expect(occluder.hidden(past, view)).toBe(false);
        }
        occluder.prepare(view);
        expect(occluder.scaleFor(view)!).toBeGreaterThan(0.65);
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(floor);
      });

      it("stays sound when the canyon loads in after a walk settled: the load drops it back to the floor at once", () => {
        fakeClock();
        const { occluder, view, jobs, refine, floor, past, tick } = canyon();
        for (let t = 0; t < 20000 && (t < 2 || jobs.waiting > 0); t++) {
          tick();
        }
        occluder.prepare(view);
        const settled = occluder.scaleFor(view)!;
        expect(settled).toBeGreaterThan(0.99); // over the leaf's own mesh
        expect(occluder.hidden(past, view)).toBe(true);
        refine();
        // The very next selection: the floor (about 0.608), not the settled scale.
        occluder.prepare(view);
        expect(occluder.scaleFor(view)!).toBeCloseTo(
          1 - 2_500_000 / Math.min(...wgs84.radii),
          3,
        );
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(floor);
        expect(occluder.hidden(past, view)).toBe(false);
      });

      it("cancels the walk when the camera leaves its cell; the old cell's scale is not used in the new one", async () => {
        fakeClock();
        const jobs = phased();
        const reported: unknown[] = [];
        const { occluder, at } = sliced({
          jobs,
          report: (e) => reported.push(e),
        });
        occluder.prepare(at(0));
        drain(jobs, Infinity);
        occluder.prepare(at(0));
        expect(occluder.scaleFor(at(0))).toBe(inline(0));
        // A walk for the new cell starts; the old cell's scale is dropped.
        occluder.prepare(at(0.03));
        expect(occluder.scaleFor(at(0.03))).toBeUndefined();
        jobs.apply(0.05);
        expect(jobs.waiting).toBe(1);
        // And back again mid-walk: that walk ends.
        occluder.prepare(at(0));
        expect(jobs.stats.canceledTotal).toBe(1);
        expect(occluder.scaleFor(at(0))).toBeUndefined();
        drain(jobs, Infinity);
        occluder.prepare(at(0));
        expect(occluder.scaleFor(at(0))).toBe(inline(0));
        await Promise.resolve();
        expect(reported).toEqual([]); // a cancel is not a failure
      });
    });

    describe("the floor", () => {
      const R_MIN = Math.min(...wgs84.radii);
      const R_EQ = wgs84.radii[0]!;
      const empty = () =>
        ({
          volume: {
            kind: "region",
            region: regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]),
            sphere: sphereFromObb(
              regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]).obb,
            ),
          },
          children: [],
        }) as unknown as Tile;
      const viewOn = (factor: number): SelectionView =>
        ({
          id: 1,
          position: wgs84.cartographicToCartesian(
            { longitude: 0, latitude: 0, height: 10 },
            new Float64Array(3),
          ),
          curvilinearMap: curvilinearMapOf(factor, { heights: true }),
        }) as unknown as SelectionView;
      /** The angle out to which the camera sees over a ball of scaled radius `r`, to a point at scaled radius `p`. */
      const horizon = (view: SelectionView, r: number, p: number) => {
        const position = view.position;
        const c = Math.hypot(
          position[0]! / wgs84.radii[0]!,
          position[1]! / wgs84.radii[1]!,
          position[2]! / wgs84.radii[2]!,
        );
        return Math.acos(r / c) + Math.acos(r / p);
      };

      it("culls the far side from the first tick, with no tile loaded and no walk", () => {
        const occluder = new BodyOccluder({
          root: empty(),
          flat: false,
          enabled: () => true,
          budgetMs: 0, // a call steps no walk
          floor: { min: -11_000, max: 9000 },
        });
        const view = viewOn(1);
        occluder.prepare(view);
        expect(occluder.scaleFor(view)).toBeCloseTo(1 - 11_000 / R_MIN, 9);
        // Halfway round the body, and just past the horizon over the floor.
        expect(occluder.hidden(regionVolume(3, 3.0005, 0, 9000), view)).toBe(
          true,
        );
        expect(occluder.hidden(regionVolume(0.2, 0.2005, 0, 0), view)).toBe(
          true,
        );
      });

      for (const factor of [1, 10]) {
        it(`never culls a tile in plain sight over the lowest stated terrain, at ${factor}×`, () => {
          const occluder = new BodyOccluder({
            root: empty(),
            flat: false,
            enabled: () => true,
            budgetMs: 0,
            floor: { min: -11_000, max: 9000 },
          });
          const view = viewOn(factor);
          occluder.prepare(view);
          // Terrain all at the stated lowest, drawn `factor` times as deep,
          // at the equator: a ball of this scaled radius.
          const lowest = 1 - (11_000 * factor) / R_EQ;
          expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(lowest);
          // A tile at the surface just inside the horizon over that ball.
          const theta = horizon(view, lowest, 1) - 0.002;
          expect(
            occluder.hidden(regionVolume(theta, theta + 0.0005, 0, 0), view),
          ).toBe(false);
        });
      }

      it("takes off the chord dip of the coarsest mesh drawn", () => {
        // One tile 3 rad wide at the stated lowest: its triangles' edges are
        // 3/32 rad, so their chords dip below its vertices by about 1.1 per mille.
        const coarse = tileOf(-1.5, 1.5, -11_000, 0);
        const root = empty();
        (root as { children: Tile[] }).children = [coarse];
        (coarse as { parent?: Tile }).parent = root;
        const occluder = new BodyOccluder({
          root,
          flat: false,
          enabled: () => true,
          budgetMs: 0,
          floor: { min: -11_000, max: 9000 },
        });
        const view = viewOn(1);
        occluder.prepare(view);
        const edge = Math.hypot(3 / 32, 0.02 / 32);
        const chord = (1 - 11_000 / R_EQ) * Math.cos(edge / 2);
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(chord);
      });

      /** A tile of one triangle, equilateral in its rectangle's (longitude, latitude) metric with `edge` rad edges, at height `height` m. */
      const equilateral = (edge: number, height: number, level = 0): Tile => {
        const rect = {
          west: -edge / 2,
          south: -edge / 2,
          east: edge / 2,
          north: edge / 2,
        };
        const tile = tileOf(rect.west, rect.east, height, level);
        const g = tile.globe as unknown as {
          rectangle: unknown;
          heights: unknown;
        };
        g.rectangle = rect;
        g.heights = {
          u: Uint16Array.of(0, 32767, 16384),
          v: Uint16Array.of(0, 0, Math.round((Math.sqrt(3) / 2) * 32767)),
          h: Uint16Array.of(0, 0, 0),
          triangles: Uint32Array.of(0, 1, 2),
          minimumHeight: height,
          maximumHeight: height,
        };
        return tile;
      };
      const floorOver = (
        tile: Tile,
        o: { unloads?: () => number; signature?: () => number } = {},
      ) => {
        const root = empty();
        (root as { children: Tile[] }).children = [tile];
        (tile as { parent?: Tile }).parent = root;
        const occluder = new BodyOccluder({
          root,
          flat: false,
          enabled: () => true,
          budgetMs: 0,
          floor: { min: -11_000, max: 9000 },
          ...o,
        });
        const view = viewOn(1);
        occluder.prepare(view);
        return { occluder, view, root };
      };

      it("takes off an equilateral triangle's dip, at its center's angle on the sphere, not edge / 2", () => {
        // Every vertex at the stated lowest, 0.6 rad apart: the triangle's
        // middle lies asin(2·sin(0.3) / sqrt(3)) rad from each, so it dips
        // by cos of that.
        const edge = 0.6;
        const { occluder, view } = floorOver(equilateral(edge, -11_000));
        const lowest = 1 - 11_000 / R_MIN;
        const angle = Math.asin((2 * Math.sin(edge / 2)) / Math.sqrt(3));
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(
          lowest * Math.cos(angle),
        );
        // And no looser than the margin makes it.
        expect(occluder.scaleFor(view)!).toBeGreaterThan(
          lowest * Math.cos(angle * 1.1) - 1e-5,
        );
      });

      it("gives no floor over a triangle past the clamp: it may reach the center", () => {
        // 2.5 rad edges: the padded angle is past a quarter turn, so the
        // keep is exactly 0, and so is the floor.
        const { occluder, view } = floorOver(equilateral(2.5, -11_000));
        expect(occluder.scaleFor(view)).toBeUndefined();
      });

      it("recomputes the floor after an eviction that a load leaves unseen in the signature", () => {
        // A fine tile is drawn; one tile is evicted and another loads in the
        // same interval (the signature, loads plus tiles, is unchanged), and a
        // coarser tile is drawn. The unloads tell.
        let unloaded = 0;
        const { occluder, view, root } = floorOver(equilateral(0.05, -11_000), {
          unloads: () => unloaded,
          signature: () => 7,
        });
        const fine = occluder.scaleFor(view)!;
        const coarse = equilateral(0.6, -11_000);
        (root as { children: Tile[] }).children = [coarse];
        (coarse as { parent?: Tile }).parent = root;
        occluder.prepare(view);
        expect(occluder.scaleFor(view)).toBe(fine); // the cached floor, unloads unchanged
        unloaded = 1;
        occluder.prepare(view);
        expect(occluder.scaleFor(view)!).toBeLessThan(fine - 0.01);
      });

      it("is tightened by a settled walk, dropped back at once by a load under its cap, and kept through a load elsewhere", () => {
        let tiles = 1;
        const jobs = phased();
        const { occluder, at, near, root } = sliced({
          jobs,
          signature: () => tiles,
          floor: { min: -11_000, max: 9000 },
          map: curvilinearMapOf(10, { heights: true }),
        });
        const view = at(0);
        const floor = 1 - 110_000 / R_MIN; // the stated lowest, drawn ×10
        occluder.prepare(view);
        // (Less the tiles' chord dip, under a ten-millionth.)
        expect(occluder.scaleFor(view)!).toBeCloseTo(floor, 5);
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(floor);
        drain(jobs, Infinity);
        occluder.prepare(view);
        // The basin's drawn floor (-50 km) is above the floor's (-110 km).
        const settled = occluder.scaleFor(view)!;
        expect(settled).toBeGreaterThan(floor + 0.005);
        // A tile loads far away, outside the settled walk's cap: kept.
        const far = tileOf(2.5, 2.54, 0);
        (root as { children: Tile[] }).children.push(far);
        tiles = 2;
        occluder.prepare(view);
        expect(occluder.scaleFor(view)).toBe(settled);
        // Children appear under the camera, inside its cap: the floor at once.
        const kids = [0, 1, 2, 3].map((i) => {
          const kid = tileOf(-0.02 + i * 0.01, -0.01 + i * 0.01, 0, 13);
          (kid as { parent?: Tile }).parent = near;
          return kid;
        });
        (near as { children: Tile[] }).children = kids;
        tiles = 3;
        occluder.prepare(view);
        // (Less the tiles' chord dip, under a ten-millionth.)
        expect(occluder.scaleFor(view)!).toBeCloseTo(floor, 5);
        expect(occluder.scaleFor(view)!).toBeLessThanOrEqual(floor);
      });
    });

    it("takes a completed walk's result even when it is lower: the bound over the cap fell", () => {
      const jobs = phased();
      let unloaded = 0;
      const { occluder, at, basin } = sliced({ jobs, unloads: () => unloaded });
      occluder.prepare(at(0));
      drain(jobs, Infinity);
      occluder.prepare(at(0));
      const before = occluder.scaleFor(at(0))!;
      expect(before).toBe(inline(0));
      // The basin is unloaded and loaded again with a lower floor (-8000 m,
      // drawn -80 km), beyond anything its refit allows: the old scale would
      // stand above it. An unload drops the scale (the engine changes a
      // tile's heights only by loading or unloading it, and loads stay within
      // a measured refit), and the new walk's result replaces it.
      raise(basin, -8000);
      unloaded = 1;
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBeUndefined(); // dropped, not kept
      drain(jobs, Infinity);
      occluder.prepare(at(0));
      const after = occluder.scaleFor(at(0))!;
      expect(after).toBeLessThan(before);
      expect(after).toBe(inline(0, -8000));
      // And it is sound: no larger than the lowered floor's scaled radius.
      expect(after).toBeLessThanOrEqual((6378137 - 80000) / 6378137 + 1e-9);
    });

    it("has no scale after a completed walk that finds none, though an earlier one found one", () => {
      const jobs = phased();
      let unloaded = 0;
      const { occluder, at, basin } = sliced({ jobs, unloads: () => unloaded });
      occluder.prepare(at(0));
      drain(jobs, Infinity);
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBe(inline(0));
      // The basin is unloaded and loaded again with its drawn floor at the
      // body's center: no ball is sound.
      raise(basin, -637_800);
      unloaded = 1;
      occluder.prepare(at(0));
      drain(jobs, Infinity);
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBeUndefined();
      expect(inline(0, -637_800)).toBeUndefined();
      // It settled on finding none: no new walk starts while nothing changes.
      occluder.prepare(at(0));
      expect(jobs.waiting).toBe(0);
    });

    it("wakes the loop when a phase's result changes the scale, the last one too", () => {
      const jobs = phased();
      let wakes = 0;
      const { occluder, at } = sliced({ jobs, wake: () => wakes++ });
      occluder.prepare(at(0));
      expect(wakes).toBe(0);
      // The whole walk in one phase: nothing waits after it, so only the
      // wake brings the tick that uses the scale.
      jobs.apply(Infinity);
      expect(jobs.waiting).toBe(0);
      expect(wakes).toBeGreaterThan(0);
      // A walk that finds nothing new (the same tiles) doesn't wake.
      const before = wakes;
      occluder.prepare(at(0));
      jobs.apply(Infinity);
      expect(wakes).toBe(before);
    });

    it("keeps a call's budget while no loop takes the phase, and goes on in the next call", () => {
      const expected = inline(0);
      const jobs = new Jobs({ size: 1, post: () => {} }); // not phased
      const { occluder, at } = sliced({ jobs, budgetMs: 0 });
      let calls = 0;
      let scale: number | undefined;

      for (; calls < 100000 && scale !== expected; calls++) {
        occluder.prepare(at(0));
        expect(jobs.waiting).toBe(0); // never a slice: the call steps it
        scale = occluder.scaleFor(at(0));
        if (scale !== undefined) {
          expect(scale).toBe(expected); // no partial walk's scale
        }
      }
      expect(calls).toBeGreaterThan(1);
      expect(scale).toBe(expected);
    });

    it("takes only a call's budget when the loop stops mid-walk, and the calls finish it", () => {
      const expected = inline(0);
      const jobs = phased();
      const { occluder, at } = sliced({ jobs, budgetMs: 0 });
      occluder.prepare(at(0));
      jobs.apply(0);
      jobs.phased = false; // the loop stops: the phase runs what is left, unbounded
      expect(jobs.waiting).toBe(0);
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBeUndefined();
      for (
        let i = 0;
        i < 100000 && occluder.scaleFor(at(0)) !== expected;
        i++
      ) {
        occluder.prepare(at(0));
        const scale = occluder.scaleFor(at(0));
        if (scale !== undefined) {
          expect(scale).toBe(expected); // no partial walk's scale
        }
      }
      expect(occluder.scaleFor(at(0))).toBe(expected);
    });

    it("isn't starved while tiles stream: decodes that spend each phase's budget still leave the walk its floor", () => {
      const expected = inline(0);
      const posted: number[] = [];
      const jobs = new Jobs({
        size: 1,
        post: (_worker, message) => posted.push(message.id),
      });
      jobs.phased = true;
      const { occluder, at } = sliced({ jobs });
      occluder.prepare(at(0));
      // A decode arrives before every phase, and its main-thread step takes
      // longer than the phase's whole budget.
      const busy = (ms: number) => {
        const end = performance.now() + ms;
        while (performance.now() < end) {
          // the decode's main-thread step
        }
      };
      let phases = 0;
      for (; phases < 200 && jobs.stats.slicing > 0; phases++) {
        jobs.submit({ type: "decode", payload: {}, apply: () => busy(0.5) });
        jobs.reply({ id: posted.at(-1)!, ok: true, result: 0 });
        jobs.apply(0.25);
      }
      expect(jobs.stats.slicing).toBe(0);
      occluder.prepare(at(0));
      expect(occluder.scaleFor(at(0))).toBe(expected);
    });

    it("reports a walk that throws, and starts again on the next tick", () => {
      let fail = true;
      const good = curvilinearMapOf(10);
      const map: TileCurvilinearMap = {
        ...good,
        images: (points) => {
          if (fail) {
            throw new TypeError("bad heights");
          }
          return good.images!(points);
        },
      };
      const jobs = phased();
      const reported: unknown[] = [];
      const { occluder, at } = sliced({
        jobs,
        map,
        report: (e) => reported.push(e),
      });
      occluder.prepare(at(0));
      jobs.apply(Infinity);
      expect(jobs.stats.slicing).toBe(0);
      return Promise.resolve().then(() => {
        expect(reported).toHaveLength(1);
        expect((reported[0] as Error).message).toBe("bad heights");
        fail = false;
        occluder.prepare(at(0)); // same cell: a new walk all the same
        expect(jobs.stats.slicing).toBe(1);
        drain(jobs, Infinity);
        occluder.prepare(at(0));
        expect(occluder.scaleFor(at(0))).toBe(inline(0));
      });
    });

    it("walks for two views at once, each to its own scale", () => {
      const jobs = phased();
      const { occluder, at } = sliced({ jobs });
      occluder.prepare(at(0, 1));
      occluder.prepare(at(0.03, 2));
      expect(jobs.stats.slicing).toBe(2);
      drain(jobs);
      occluder.prepare(at(0, 1));
      occluder.prepare(at(0.03, 2));
      expect(occluder.scaleFor(at(0, 1))).toBe(inline(0));
      expect(occluder.scaleFor(at(0.03, 2))).toBe(inline(0.03));
    });

    it("stops the walk when the premise fails, and when the occluder is disposed", () => {
      const jobs = phased();
      let enabled = true;
      const near = tileOf(-0.02, 0.02, 0);
      const world = regionFromJson([-Math.PI, -1.5, Math.PI, 1.5, -1000, 9000]);
      const root = {
        volume: {
          kind: "region",
          region: world,
          sphere: sphereFromObb(world.obb),
        },
        children: [near],
      } as unknown as Tile;
      const occluder = new BodyOccluder({
        root,
        flat: false,
        enabled: () => enabled,
        jobs,
      });
      const view = {
        id: 1,
        position: wgs84.cartographicToCartesian(
          { longitude: 0, latitude: 0, height: 10 },
          new Float64Array(3),
        ),
        curvilinearMap: curvilinearMapOf(10),
      } as unknown as SelectionView;
      occluder.prepare(view);
      expect(jobs.stats.slicing).toBe(1);
      enabled = false; // a region is added, say
      occluder.prepare(view);
      expect(jobs.stats.slicing).toBe(0);
      enabled = true;
      occluder.prepare(view);
      expect(jobs.stats.slicing).toBe(1);
      occluder.dispose(); // the globe is destroyed
      expect(jobs.stats.slicing).toBe(0);
    });
  });
});

/** A direction on the unit sphere from longitude and latitude, rad. */
function direction(lon: number, lat: number): number[] {
  return [
    Math.cos(lat) * Math.cos(lon),
    Math.cos(lat) * Math.sin(lon),
    Math.sin(lat),
  ];
}

/** Points on the circle where a cap of angle `cap` about the north pole meets the sphere, at these angles around it, rad. */
function onCircle(cap: number, ...around: number[]): number[][] {
  return around.map((a) => direction(a, Math.PI / 2 - cap));
}

const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]!);
const dot = (a: number[], b: number[]) =>
  a.reduce((s, x, i) => s + x * b[i]!, 0);
const scale = (a: number[], k: number) => a.map((x) => x * k);

/** The angle between two directions at the center, rad. */
function arc(a: number[], b: number[]): number {
  return 2 * Math.asin(Math.hypot(...sub(a, b)) / 2);
}

/** The flat triangle's point nearest the origin (Ericson, Real-Time Collision Detection, 5.1.5), and its distance. */
function nearest(a: number[], b: number[], c: number[]): number {
  const p = [0, 0, 0];
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) {
    return Math.hypot(...a);
  }
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) {
    return Math.hypot(...b);
  }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    return Math.hypot(...a.map((x, i) => x + (d1 / (d1 - d3)) * ab[i]!));
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) {
    return Math.hypot(...c);
  }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    return Math.hypot(...a.map((x, i) => x + (d2 / (d2 - d6)) * ac[i]!));
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return Math.hypot(...b.map((x, i) => x + w * (c[i]! - x)));
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return Math.hypot(...a.map((x, i) => x + ab[i]! * v + ac[i]! * w));
}

/** The largest angle at the triangle's corners, in its plane, rad. */
function largestAngle(a: number[], b: number[], c: number[]): number {
  const at = (p: number[], q: number[], r: number[]) => {
    const u = sub(q, p);
    const v = sub(r, p);
    return Math.acos(dot(u, v) / (Math.hypot(...u) * Math.hypot(...v)));
  };
  return Math.max(at(a, b, c), at(b, c, a), at(c, a, b));
}

describe("the chord term on a sphere (CS-1568)", () => {
  // Triangles inscribed in a circle of the sphere: a side is a diameter of
  // the circle for a right triangle, and an arc of more than half the circle
  // away from the third vertex makes the angle there obtuse.
  const CASES = {
    acute: onCircle(0.5, 0, 2.0, 4.1),
    equilateral: onCircle(0.9, 0, (2 * Math.PI) / 3, (4 * Math.PI) / 3),
    right: onCircle(0.7, 0, Math.PI, 1.2),
    obtuse: onCircle(0.8, 0, 2.6, 1.0),
    "obtuse, thin": onCircle(0.6, 0, 2.0, 0.2),
  };

  it("builds the triangles the cases name", () => {
    const angle = (name: keyof typeof CASES) =>
      largestAngle(...(CASES[name] as [number[], number[], number[]]));
    expect(angle("acute")).toBeLessThan(Math.PI / 2 - 0.1);
    expect(angle("equilateral")).toBeCloseTo(Math.PI / 3, 12);
    expect(angle("right")).toBeCloseTo(Math.PI / 2, 12);
    expect(angle("obtuse")).toBeGreaterThan(Math.PI / 2 + 0.1);
    expect(angle("obtuse, thin")).toBeGreaterThan(Math.PI / 2 + 0.5);
  });

  for (const [name, [a, b, c]] of Object.entries(CASES)) {
    it(`never stays out further than the ${name} triangle does, at any heights above its lowest vertex`, () => {
      const edge = Math.max(arc(a!, b!), arc(b!, c!), arc(c!, a!));
      const keep = keepOfEdge(edge);
      expect(keep).toBeGreaterThan(0);
      // On the sphere.
      expect(keep).toBeLessThanOrEqual(nearest(a!, b!, c!));
      // Vertices raised, the lowest at radius 1.
      for (const [ra, rb, rc] of [
        [1, 1.05, 1.2],
        [1.3, 1, 1.1],
        [1.02, 1.4, 1],
      ]) {
        expect(keep).toBeLessThanOrEqual(
          nearest(scale(a!, ra!), scale(b!, rb!), scale(c!, rc!)),
        );
      }
      // Any edge at least as long keeps no more.
      expect(keepOfEdge(edge * 1.01)).toBeLessThanOrEqual(keep);
    });
  }

  it("is the margin times the exact angle of an equilateral triangle, for edges up to the clamp", () => {
    // The flat circumradius, edge / sqrt(3), with the 1.1 margin, put the
    // keep above these triangles' nearest points from about 1.85 rad.
    for (let edge = 0.01; edge < 2.05; edge += 0.01) {
      const cap = Math.asin((2 * Math.sin(edge / 2)) / Math.sqrt(3));
      const [a, b, c] = onCircle(cap, 0, (2 * Math.PI) / 3, (4 * Math.PI) / 3);
      const truth = nearest(a!, b!, c!);
      expect(arc(a!, b!)).toBeCloseTo(edge, 12);
      expect(keepOfEdge(edge)).toBeLessThanOrEqual(truth);
      expect(keepOfEdge(edge)).toBeCloseTo(
        Math.cos(Math.acos(truth) * 1.1),
        12,
      );
    }
  });

  it("keeps exactly nothing past the clamp, however long the edge in longitude and latitude", () => {
    // The padded angle reaches a quarter turn at about 2.06 rad; the
    // bound's own angle reaches it at 2π / 3; an arc is at most π, though
    // an edge measured in longitude and latitude can be longer.
    expect(keepOfEdge(2.0)).toBeGreaterThan(0);
    for (const edge of [
      2.07,
      2.2,
      2.5,
      Math.PI,
      4,
      Math.hypot(Math.PI, Math.PI),
      2 * Math.PI,
      7,
    ]) {
      expect(keepOfEdge(edge)).toBe(0);
    }
    expect(keepOfEdge(0)).toBe(1);
  });

  it("keeps nothing of a triangle on a great circle, which holds the center", () => {
    // Three points on a great circle: the flat triangle holds the center.
    const [a, b, c] = onCircle(
      Math.PI / 2,
      0,
      (2 * Math.PI) / 3,
      (4 * Math.PI) / 3,
    );
    expect(nearest(a!, b!, c!)).toBeLessThan(1e-12);
    const edge = Math.max(arc(a!, b!), arc(b!, c!), arc(c!, a!));
    expect(keepOfEdge(edge)).toBe(0);
  });
});
