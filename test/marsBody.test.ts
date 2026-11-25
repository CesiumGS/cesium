// CS-569: Mars is a known body, so content on it loads, and what the engine
// doesn't have for it yet (a frame in the frame tree, the sun) says so once.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createFrameCatalog } from "../packages/frames/src/catalog.ts";
import { createFramesResolver } from "../packages/frames/src/resolver.ts";
import { EARTH, MARS, MOON } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { syntheticFrameData } from "./syntheticFrames.ts";

let engine: Engine;
const worlds: World[] = [];
beforeAll(async () => {
  engine = await fakeEngine();
});
afterEach(() => {
  for (const world of worlds.splice(0)) {
    engine.removeWorld(world);
  }
  vi.restoreAllMocks();
});

const newWorld = (): World => {
  const world = engine.createWorld();
  worlds.push(world);
  return world;
};
const errors = (kind: "camera" | "support") =>
  engine.errors.filter((e) => e.kind === kind);

describe("MARS", () => {
  it("is the IAU's ellipsoid, without an atmosphere", () => {
    expect(Array.from(MARS.ellipsoid.radii)).toEqual([
      3_396_190, 3_396_190, 3_376_200,
    ]);
    expect(MARS.naifId).toBe(499);
    expect(MARS.atmosphere).toBeUndefined();
  });

  it("has a terrain band that is MOLA's extremes with a stated margin", () => {
    // MOLA: -8,200 m and +21,300 m above the areoid. The areoid's offset from
    // this ellipsoid isn't cited, so the band holds at least 2 km beyond each.
    expect(MARS.terrainBand).toEqual({ min: -11_000, max: 24_000 });
    expect(MARS.terrainBand!.min).toBeLessThanOrEqual(-8_200 - 2_000);
    expect(MARS.terrainBand!.max).toBeGreaterThanOrEqual(21_300 + 2_000);
  });
});

describe("a view on a body whose sun is a placeholder", () => {
  it("a view on Mars says once that it is lit with the Earth's sun", () => {
    const world = newWorld();
    const placeholder = () =>
      errors("support").filter((e) => e.notice?.rule === "body.placeholderSun");
    const before = placeholder().length;
    engine.addView({ target: new OffscreenTarget(64, 48), world, body: MARS });
    const added = placeholder().slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]!.message).toMatch(
      /light limited: asked Mars's sun, given the Earth's sun, a placeholder, because .*Earth's distance's.*no reference frame.*\(body\.placeholderSun\)/,
    );
    expect(added[0]!.notice?.rule).toBe("body.placeholderSun");
  });

  it("a view on the Earth or the Moon says nothing of it", () => {
    const world = newWorld();
    const before = engine.errors.filter((e) =>
      e.message.includes("body.placeholderSun"),
    ).length;
    engine.addView({ target: new OffscreenTarget(64, 48), world });
    engine.addView({ target: new OffscreenTarget(64, 48), world, body: MOON });
    const after = engine.errors.filter((e) =>
      e.message.includes("body.placeholderSun"),
    ).length;
    expect(after).toBe(before);
    expect(EARTH.name).toBe("Earth");
  });
});

describe("a Mars anchor in the frame tree's resolver", () => {
  it("is refused once, and the tick goes on with the Earth's anchor placed", () => {
    const world = newWorld();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world,
    });
    const earth = world.bodyAnchor(EARTH);
    const mars = world.bodyAnchor(MARS);
    const catalog = createFrameCatalog({ data: syntheticFrameData() });
    engine.cameras.setResolver(world, createFramesResolver(catalog));
    const before = errors("camera").filter((e) =>
      e.message.includes("Mars"),
    ).length;
    const update = () => engine.cameras.update();
    for (let i = 0; i < 3; i++) {
      expect(update).not.toThrow();
    }
    const reported = errors("camera").filter((e) => e.message.includes("Mars"));
    expect(reported.length - before).toBe(1);
    const report = reported.at(-1)!;
    expect(report.count).toBe(1);
    expect(report.message).toMatch(
      /a view keeps its last good placement of Mars \(until it has one, the view draws it at the render root's origin\).*NAIF id 499.*ITRF.*MOON_ME.*no Mars rotation model or ephemeris/,
    );
    // The Mars anchor never had a placement: the identity, the render root's
    // origin. The Earth's was placed, and nothing reported it.
    expect(Array.from(view.anchorPlacement(mars))).toEqual([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    expect(
      errors("camera").filter((e) => !e.message.includes("Mars")),
    ).toHaveLength(0);
    expect(view.anchorPlacement(earth).every(Number.isFinite)).toBe(true);
  });
});
