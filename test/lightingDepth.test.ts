// CS-1443: atmosphere lighting warns, once, when a view's eye sits far below
// the surface (content placed in raw engineering coordinates). Hermetic: the
// fake GPU, no clock.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { EARTH, MOON } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import {
  LIGHTING_DEPTH_MARGIN,
  lightingDepthLimit,
} from "../packages/core/src/scene/lightingDepth.ts";
import { fakeEngine } from "./fakeGpu.ts";

const EARTH_RADIUS = 6_378_137;

let engine: Engine;
const created: View[] = [];

beforeAll(async () => {
  engine = await fakeEngine();
});

afterEach(() => {
  for (const view of created.splice(0)) {
    engine.removeView(view);
  }
});

/** A view with one draw in its world (lit content), the eye `eyeHeight` m above the equator. */
function scene(
  eyeHeight: number,
  options: Parameters<Engine["addView"]>[0] extends infer O
    ? Partial<NonNullable<O>>
    : never = {},
  draw = true,
): View {
  const world = engine.createWorld({
    maxDraws: 4,
    vertexBytes: 1 << 16,
    indexBytes: 1 << 16,
  });
  if (draw) {
    world.addDraw({ mesh: world.addMesh(createBox()) });
  }
  const view = engine.addView({
    target: new OffscreenTarget(64, 48),
    world,
    ...options,
  });
  created.push(view);
  view.camera.position.set([EARTH_RADIUS + eyeHeight, 0, 0]);
  view.camera.direction.set([-1, 0, 0]);
  view.camera.orient(Float64Array.of(0, 0, 1));
  return view;
}

function reports() {
  return engine.errors.filter((e) =>
    e.message.includes("lighting comes from the atmosphere"),
  );
}

describe("atmosphere lighting far below the surface (CS-1443)", () => {
  it("states the threshold: the deepest terrain plus 1,000 m", () => {
    expect(EARTH.terrainBand!.min).toBe(-11_000);
    expect(LIGHTING_DEPTH_MARGIN).toBe(1_000);
    expect(lightingDepthLimit(EARTH)).toBe(12_000);
    expect(lightingDepthLimit(MOON)).toBe(10_200);
  });

  it("says nothing for the engine's own warm-up view (its eye is at the origin)", () => {
    expect(reports().length).toBe(0);
  });

  it("warns once when the eye is deeper, naming the likely cause", () => {
    const before = reports().length;
    scene(-5_000_000);
    engine.renderFrame();
    engine.renderFrame();
    engine.renderFrame();
    const found = reports();
    expect(found.length - before).toBe(1);
    expect(found.at(-1)!.count).toBe(1);
    expect(found.at(-1)!.kind).toBe("frame");
    expect(found.at(-1)!.message).toMatch(
      /5,000,000 m below the Earth ellipsoid, deeper than 12,000 m .*raw engineering coordinates/,
    );
  });

  it("warns for content in raw engineering coordinates, an eye 10 m from the body's center", () => {
    const before = reports().length;
    const view = scene(0);
    view.camera.position.set([0, 0, 10]);
    engine.renderFrame();
    const found = reports();
    expect(found.length - before).toBe(1);
    expect(found.at(-1)!.message).toMatch(
      /is 6,356,742 m below the Earth ellipsoid.*raw engineering coordinates/,
    );
  });

  it("says nothing for a camera still at the origin (never placed)", () => {
    const before = reports().length;
    const view = scene(0);
    view.camera.position.set([0, 0, 0]);
    engine.renderFrame();
    expect(reports().length).toBe(before);
  });

  it("warns again after the eye sat at the origin, then went deep once more", () => {
    const view = scene(-5_000_004);
    engine.renderFrame();
    view.camera.position.set([0, 0, 0]);
    engine.renderFrame();
    view.camera.position.set([EARTH_RADIUS - 5_000_004, 0, 0]);
    engine.renderFrame();
    const found = reports().filter((e) => e.message.includes("5,000,004 m"));
    expect(found.length).toBe(1);
    expect(found[0]!.count).toBe(2);
  });

  it("does not warn at the surface, in terrain's depth or in the air", () => {
    const before = reports().length;
    for (const height of [0, 1_000, -500, -11_000, -11_900, 400_000]) {
      scene(height);
      engine.renderFrame();
    }
    expect(reports().length).toBe(before);
  });

  it("warns past the limit, one meter beyond it", () => {
    const before = reports().length;
    scene(-11_990);
    engine.renderFrame();
    expect(reports().length).toBe(before);
    scene(-12_001);
    engine.renderFrame();
    expect(reports().length - before).toBe(1);
  });

  it("does not warn when the light is set by number and procedural", () => {
    const before = reports().length;
    scene(-5_000_000, {
      lighting: { sunIlluminance: 100_000, environment: "procedural" },
    });
    engine.renderFrame();
    expect(reports().length).toBe(before);
  });

  it("warns when only the environment comes from the atmosphere", () => {
    const before = reports().length;
    scene(-5_000_001, { lighting: { sunIlluminance: 100_000 } });
    engine.renderFrame();
    expect(reports().length - before).toBe(1);
  });

  it("does not warn with no content, or on a body without an atmosphere", () => {
    const before = reports().length;
    scene(-5_000_002, {}, false);
    engine.renderFrame();
    expect(reports().length).toBe(before);
    const view = scene(0, { body: MOON });
    view.camera.position.set([1_000_000, 0, 0]); // 737 km deep
    engine.renderFrame();
    expect(reports().length).toBe(before);
  });

  it("warns again when the eye returns above and goes deep once more", () => {
    const before = reports().length;
    const view = scene(-5_000_003);
    engine.renderFrame();
    view.camera.position.set([EARTH_RADIUS + 100, 0, 0]);
    engine.renderFrame();
    engine.renderFrame();
    view.camera.position.set([EARTH_RADIUS - 5_000_003, 0, 0]);
    engine.renderFrame();
    const found = reports().filter((e) => e.message.includes("5,000,003 m"));
    expect(found.length).toBe(1);
    expect(found[0]!.count).toBe(2);
    expect(reports().length - before).toBe(1);
  });
});
