// Rays through the frame tree (frames 5b, Task 7): a stub resolver places a
// station on the Earth's anchor and the Moon's anchor 384,400 km away, moving
// at 1 km/s.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  FrameUnavailableError,
  type FrameKey,
  type FrameResolver,
} from "../packages/core/src/camera/frameResolver.ts";
import { C } from "../packages/core/src/math/constants.ts";
import type { QueryRay } from "../packages/core/src/query/queries.ts";
import { EARTH, MOON } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { obb, sphereFromObb } from "../packages/core/src/streaming/volumes.ts";
import type { Tileset3D } from "../packages/core/src/streaming/Tileset3D.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R_EARTH = 6_378_137;
const MOON_X = 384_400_000;
const MOON_R = 1_737_400;

describe("rays through the frame tree", () => {
  let engine: Engine;
  let world: World;
  let places: Map<FrameKey, (seconds: number) => [number, number, number]>;
  let broken: Set<FrameKey>;
  let station: FrameKey;
  let inertial: FrameKey;
  let table: FrameResolver;
  beforeAll(async () => {
    engine = await fakeEngine();
  });
  function setup(): void {
    world = engine.createWorld();
    station = { name: "station" };
    inertial = { name: "inertial" };
    broken = new Set();
    places = new Map<FrameKey, (s: number) => [number, number, number]>([
      [world.root, () => [0, 0, 0]],
      [inertial, () => [0, 0, 0]],
      [station, () => [R_EARTH, 0, 0]],
      [world.bodyAnchor(EARTH), () => [0, 0, 0]],
      [world.bodyAnchor(MOON), (s) => [MOON_X, 1000 * s, 0]],
    ]);
    const place = (key: FrameKey, s: number) => {
      if (broken.has(key)) {
        throw new FrameUnavailableError(key.name, "loading");
      }
      const f = places.get(key);
      if (!f) {
        throw new Error(`stub: ${key.name} is unknown`);
      }
      return f(s);
    };
    const resolver: FrameResolver = {
      resolve(frame, base, seconds, out) {
        const a = place(frame, seconds);
        const b = place(base, seconds);
        out.fill(0);
        out[0] = out[5] = out[10] = out[15] = 1;
        out[12] = a[0] - b[0];
        out[13] = a[1] - b[1];
        out[14] = a[2] - b[2];
        return out;
      },
      routeRevision: () => 0,
    };
    table = resolver;
    engine.cameras.setResolver(world, resolver);
  }
  afterEach(() => {
    engine.removeWorld(world);
  });

  /** A ray from the station along +X, aimed at the Moon's center offset by (0, y, 0). */
  const toMoon = (y = 0): QueryRay => ({
    from: [0, 0, 0],
    to: [MOON_X - R_EARTH, y, 0],
  });

  it("carries rays from their reference frame into each target's anchor", async () => {
    setup();
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: station,
      seconds: 0,
      rays: [toMoon()],
      targets: [{ kind: "body", body: MOON }],
    });
    const ray = answer.rays[0]!;
    expect(ray.verdict).toBe("blocked");
    // The Moon's near side, 1,737.4 km short of its center, in the station's frame.
    expect(ray.hit!.position[0]).toBeCloseTo(MOON_X - R_EARTH - MOON_R, 6);
    expect(ray.hit!.frame).toBe(station);
    expect(ray.hit!.target).toEqual({ kind: "body", body: MOON });
    expect(ray.accuracy.note).toMatch(/not its terrain/);
    // The stub table states no accuracy, and exactness is declared, never
    // inferred from a matrix: the route is unstated, naming the step (CS-1322).
    expect(ray.accuracy.meters).toBeUndefined();
    expect(ray.accuracy.note).toMatch(
      /not bounded: the resolver states no accuracy for its affine placement of station in .*Moon/s,
    );
    expect(ray.accuracy.note).not.toMatch(/states no error/);
  });

  it("a table that declares its accuracy gives a figure; a declared 0 m adds nothing", async () => {
    setup();
    const ask = async () =>
      (
        await engine.queries.castRays({
          anchor: undefined,
          world,
          frame: station,
          seconds: 0,
          rays: [toMoon()],
          targets: [{ kind: "body", body: MOON }],
        })
      ).rays[0]!;
    const declared = (meters: number): FrameResolver => ({
      ...table,
      accuracy: () => ({ meters, note: `declared ${meters} m` }),
    });
    engine.cameras.setResolver(world, declared(0));
    const exact = await ask();
    expect(exact.accuracy.meters).toBeTypeOf("number");
    expect(exact.accuracy.note).toMatch(/declared 0 m/);
    engine.cameras.setResolver(world, declared(3));
    const stated = await ask();
    expect(stated.accuracy.meters!).toBeGreaterThan(exact.accuracy.meters!);
  });

  it("a resolver with no accuracy whose route crosses a curvilinear map that states none can't bound the route: never 0 m", async () => {
    setup();
    /** The table's own placement, with an identity curvilinear map first. */
    const through = (accuracy?: { sigma: number }): FrameResolver => ({
      ...table,
      route(frame, base, seconds) {
        const matrix = table.resolve(
          frame,
          base,
          seconds,
          new Float64Array(16),
        );
        return {
          frame,
          base,
          seconds,
          revision: 0,
          steps: [
            {
              kind: "curvilinear",
              inverse: false,
              curvilinearMap: {
                from: frame,
                to: frame,
                revision: 0,
                description: "a host's warp",
                ...(accuracy !== undefined && { accuracy }),
                forward: (p, out) => {
                  out[0] = p[0]!;
                  out[1] = p[1]!;
                  out[2] = p[2]!;
                  return out;
                },
              },
            },
            { kind: "affine", matrix },
          ],
        };
      },
    });
    const ask = async () =>
      (
        await engine.queries.castRays({
          anchor: undefined,
          world,
          frame: station,
          seconds: 0,
          rays: [toMoon()],
          targets: [{ kind: "body", body: MOON }],
        })
      ).rays[0]!;
    engine.cameras.setResolver(world, through());
    const unstated = await ask();
    expect(unstated.accuracy.meters).toBeUndefined();
    expect(unstated.accuracy.note).toMatch(/a host's warp states no accuracy/);
    expect(unstated.accuracy.note).not.toMatch(/states no error/);
    // A stated σ doesn't make the affine step after it stated: the table
    // still declares nothing about its own placement.
    engine.cameras.setResolver(world, through({ sigma: 0 }));
    const sigma = await ask();
    expect(sigma.accuracy.meters).toBeUndefined();
    expect(sigma.accuracy.note).toMatch(/affine placement of station/);
  });

  it("reports the hit in the reference frame asked for, at float64 precision", async () => {
    setup();
    const y = 700_000;
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: station,
      reportIn: inertial,
      seconds: 0,
      rays: [toMoon(y)],
      targets: [{ kind: "body", body: MOON }],
    });
    const hit = answer.rays[0]!.hit!;
    // The analytic hit: the ray's line to (MOON_X, y) from (R_EARTH, 0) meets
    // the sphere about (MOON_X, 0).
    const dx = MOON_X - R_EARTH;
    const len = Math.hypot(dx, y);
    const ux = dx / len;
    const uy = y / len;
    // The closest approach to the center, then the half-chord about it:
    // the perpendicular distance is dx · uy, with no cancellation.
    const perpendicular = dx * uy;
    const s =
      dx * ux - Math.sqrt(MOON_R * MOON_R - perpendicular * perpendicular);
    expect(hit.frame).toBe(inertial);
    expect(hit.position[0]).toBeCloseTo(R_EARTH + s * ux, 6);
    expect(hit.position[1]).toBeCloseTo(s * uy, 6);
    expect(hit.t).toBeCloseTo(s / len, 12);
  });

  it("light-time correction places the target where it was when the light left it", async () => {
    setup();
    const y = 1_000_000;
    const ask = (correction: "geometric" | "lightTime") =>
      engine.queries.castRays({
        anchor: undefined,
        world,
        frame: station,
        correction,
        seconds: 100,
        rays: [toMoon(y)],
        targets: [{ kind: "body", body: MOON }],
      });
    const geometric = (await ask("geometric")).rays[0]!.hit!;
    const timed = (await ask("lightTime")).rays[0]!.hit!;
    // The light time to the Moon's center, about 1.26 s.
    const tau = Math.hypot(MOON_X - R_EARTH, y) / C;
    expect(geometric.seconds).toBe(100);
    expect(100 - timed.seconds!).toBeCloseTo(tau, 3);
    // The Moon was about 1.26 km back along its track: the hit moves by
    // roughly y·shift/√(R² − y²) along the ray.
    const moved = Math.hypot(
      timed.position[0]! - geometric.position[0]!,
      timed.position[1]! - geometric.position[1]!,
    );
    expect(moved).toBeGreaterThan(500);
    expect(moved).toBeLessThan(2000);
  });

  it("an impostor blocks inside its relief, clears outside it, and can't tell between", async () => {
    setup();
    const ask = (altitude: number) =>
      engine.queries.castRays({
        anchor: undefined,
        world,
        frame: world.bodyAnchor(MOON),
        seconds: 0,
        // Straight in from far out, to this height above the sphere.
        rays: [
          {
            from: [MOON_R + 100_000, 0, 0],
            to: [MOON_R + altitude, 0, 0],
          },
        ],
        targets: [{ kind: "impostor", body: MOON }],
      });
    const outside = (await ask(30_000)).rays[0]!;
    expect(outside.verdict).toBe("clear");
    const between = (await ask(5_000)).rays[0]!;
    expect(between.verdict).toBe("unknown");
    expect(between.unknown[0]!.reason).toBe("withinError");
    const inside = (await ask(-20_000)).rays[0]!;
    expect(inside.verdict).toBe("blocked");
    expect(inside.unknown.map((u) => u.reason)).toEqual(["withinError"]);
    expect(inside.accuracy.meters).toBeGreaterThanOrEqual(10_800);
  });

  it("a target whose route the resolver can't answer is unknown, with the reason; the other targets answer", async () => {
    setup();
    broken.add(world.bodyAnchor(MOON));
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: station,
      seconds: 0,
      // Down into the Earth, and one up and away.
      rays: [
        { from: [1000, 0, 0], to: [-R_EARTH, 0, 0] },
        { from: [1000, 0, 0], to: [2000, 0, 0] },
      ],
      targets: [
        { kind: "body", body: MOON },
        { kind: "body", body: EARTH },
      ],
    });
    const [down, up] = answer.rays;
    expect(down!.verdict).toBe("blocked");
    expect(down!.unknown.map((u) => u.reason)).toContain("route");
    expect(up!.verdict).toBe("unknown");
    expect(up!.unknown[0]!.reason).toBe("route");
    expect(up!.accuracy.note).toMatch(/still loading/);
  });

  it("5a's anchor queries answer as before", async () => {
    setup();
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      seconds: 0,
      rays: [{ from: [0, 0, 0], to: [1, 0, 0] }],
      targets: ["draws"],
    });
    expect(answer.rays[0]!.verdict).toBe("clear");
    expect(answer.rays[0]!.hit).toBeUndefined();
  });

  it("a string target through a frame is carried into the world's anchors", async () => {
    setup();
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: station,
      seconds: 0,
      rays: [{ from: [0, 0, 0], to: [1, 0, 0] }],
      targets: ["draws"],
    });
    expect(answer.rays[0]!.verdict).toBe("clear");
  });

  it("answers stay asynchronous", async () => {
    setup();
    let settled = false;
    const promise = engine.queries
      .castRays({
        anchor: undefined,
        world,
        frame: station,
        seconds: 0,
        rays: [toMoon()],
        targets: [{ kind: "body", body: MOON }],
      })
      .then(() => {
        settled = true;
      });
    expect(settled).toBe(false);
    await promise;
    expect(settled).toBe(true);
  });

  it("names a frame query's world", async () => {
    setup();
    await expect(
      engine.queries.castRays({
        anchor: undefined,
        frame: station,
        seconds: 0,
        rays: [toMoon()],
        targets: [{ kind: "body", body: MOON }],
      }),
    ).rejects.toThrow(/names its world/);
  });

  it("a tileset target answers from its retained geometry, in the rays' reference frame", async () => {
    setup();
    const moon = world.bodyAnchor(MOON);
    const o = obb(
      Float64Array.from([MOON_R, 0, 0]),
      Float64Array.from([20_000, 0, 0, 0, 20_000, 0, 0, 0, 20_000]),
    );
    const fake = {
      anchor: moon,
      retainGeometry: true,
      root: {
        children: [],
        volume: { kind: "box", obb: o, sphere: sphereFromObb(o) },
        viewMask: 1,
        standInMask: 0,
        geometricError: 0,
        geometry: [
          {
            positions: Float32Array.from([
              0, -5000, -5000, 0, 5000, -5000, 0, 5000, 5000, 0, -5000, 5000,
            ]),
            indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
            matrix: Float64Array.from([
              1,
              0,
              0,
              0,
              0,
              1,
              0,
              0,
              0,
              0,
              1,
              0,
              MOON_R,
              0,
              0,
              1,
            ]),
          },
        ],
      },
    } as unknown as Tileset3D;
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: moon,
      seconds: 0,
      rays: [{ from: [MOON_R + 3000, 0, 0], to: [MOON_R - 3000, 0, 0] }],
      targets: [{ kind: "tileset", tileset: fake }],
    });
    const ray = answer.rays[0]!;
    expect(ray.verdict).toBe("blocked");
    expect(ray.hit!.position[0]).toBeCloseTo(MOON_R, 6);
    expect(ray.hit!.frame).toBe(moon);
    expect(ray.hit!.target).toMatchObject({ kind: "tileset" });
  });

  it("joins a body whose route is exact and a tileset whose route is unstated: the whole states no figure, naming the tileset", async () => {
    setup();
    const earth = world.bodyAnchor(EARTH);
    const moon = world.bodyAnchor(MOON);
    const o = obb(
      Float64Array.from([MOON_R, 0, 0]),
      Float64Array.from([20_000, 0, 0, 0, 20_000, 0, 0, 0, 20_000]),
    );
    const tileset = {
      anchor: moon,
      retainGeometry: true,
      root: {
        children: [],
        volume: { kind: "box", obb: o, sphere: sphereFromObb(o) },
        viewMask: 1,
        standInMask: 0,
        geometricError: 0,
        geometry: [
          {
            positions: Float32Array.from([
              0, -5000, -5000, 0, 5000, -5000, 0, 5000, 5000, 0, -5000, 5000,
            ]),
            indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
            matrix: Float64Array.from([
              1,
              0,
              0,
              0,
              0,
              1,
              0,
              0,
              0,
              0,
              1,
              0,
              MOON_R,
              0,
              0,
              1,
            ]),
          },
        ],
      },
    } as unknown as Tileset3D;
    // From above the Earth's surface, away from it, through the tileset's quad
    // on the Moon's far side.
    const ray = {
      from: [R_EARTH + 1000, 0, 0],
      to: [MOON_X + MOON_R + 3000, 0, 0],
    };
    const cast = (
      targets: Parameters<typeof engine.queries.castRays>[0]["targets"],
    ) =>
      engine.queries.castRays({
        anchor: undefined,
        world,
        frame: earth,
        seconds: 0,
        rays: [ray],
        targets,
      });
    // The body alone: the frame is its own anchor, so its route is exact.
    const body = (await cast([{ kind: "body", body: EARTH }])).rays[0]!;
    expect(body.accuracy.meters).toBeTypeOf("number");
    // The tileset alone: the table states no accuracy for the Earth-to-Moon route.
    const far = (await cast([{ kind: "tileset", tileset }])).rays[0]!;
    expect(far.verdict).toBe("blocked");
    expect(far.accuracy.meters).toBeUndefined();
    // Together: the tileset decides, and the body's figure is not the answer's.
    const both = (
      await cast([
        { kind: "body", body: EARTH },
        { kind: "tileset", tileset },
      ])
    ).rays[0]!;
    expect(both.verdict).toBe("blocked");
    expect(both.hit!.target).toMatchObject({ kind: "tileset" });
    expect(both.accuracy.meters).toBeUndefined();
    expect(both.accuracy.note).toMatch(
      /^not bounded: .*tileset.* states no accuracy/,
    );
  });

  it("a tileset drawn under the memory limit's raise of the threshold says what it added, through the frame tree (CS-365)", async () => {
    setup();
    const moon = world.bodyAnchor(MOON);
    const o = obb(
      Float64Array.from([MOON_R, 0, 0]),
      Float64Array.from([20_000, 0, 0, 0, 20_000, 0, 0, 0, 20_000]),
    );
    const volume = { kind: "box", obb: o, sphere: sphereFromObb(o) };
    const matrix = new Float64Array(16);
    matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
    matrix[12] = MOON_R;
    const fake = {
      anchor: moon,
      retainGeometry: true,
      root: {
        // A finer child not drawn: the configured threshold would draw it.
        children: [
          {
            children: [],
            volume,
            viewMask: 0,
            standInMask: 0,
            geometricError: 2,
          },
        ],
        volume,
        viewMask: 1,
        standInMask: 0,
        geometricError: 40,
        views: [{ sse: 30 }],
        // The thresholds view 0's selection pass used.
        tileset: {
          state: {
            selectedThresholds: [
              {
                maximumScreenSpaceError: 16,
                memoryAdjustedScreenSpaceError: 32,
              },
            ],
          },
        },
        geometry: [
          {
            positions: Float32Array.from([
              0, -5000, -5000, 0, 5000, -5000, 0, 5000, 5000, 0, -5000, 5000,
            ]),
            indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
            matrix,
          },
        ],
      },
    } as unknown as Tileset3D;
    const answer = await engine.queries.castRays({
      anchor: undefined,
      world,
      frame: moon,
      seconds: 0,
      rays: [{ from: [MOON_R + 3000, 0, 0], to: [MOON_R - 3000, 0, 0] }],
      targets: [{ kind: "tileset", tileset: fake }],
    });
    const ray = answer.rays[0]!;
    expect(ray.verdict).toBe("blocked");
    expect(ray.accuracy.limited).toMatchObject({
      meters: 40,
      note: expect.stringMatching(/from 16 px to 32 px/),
    });
  });
});
