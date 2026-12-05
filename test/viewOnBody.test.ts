// A view on another body (plan 5c's Task 3): it shades in its body anchor's
// axes, so the sky's inputs (the sun, the stars' rotation and the Moon),
// which are kept in the Earth anchor's axes, are turned into those axes per
// view, in float64 (plan's call 8).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import { ViewLayout } from "../packages/core/src/render/generated/layouts.ts";
import {
  VIEW_TIME_WORD,
  VIEW_TRANSITION_WORD,
} from "../packages/core/src/render/layout.ts";
import {
  EARTH,
  MOON,
  SOLAR_ILLUMINANCE,
  type Body,
} from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { lightListFor } from "../packages/core/src/scene/lightList.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { selectionViews } from "../packages/core/src/scene/tileSelection.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { viewSkyInputs } from "../packages/core/src/scene/viewSky.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { AnchorHandle } from "../packages/core/src/scene/world/types.ts";
import { fakeEngine } from "./fakeGpu.ts";

/** A rigid place: `angle` radians about the unit `axis`, then `t`. */
function rigid(
  axis: readonly [number, number, number],
  angle: number,
  t: readonly [number, number, number],
): Float64Array {
  const [x, y, z] = axis;
  const c = Math.cos(angle),
    s = Math.sin(angle),
    k = 1 - c;
  // prettier-ignore
  return new Float64Array([
    c + x * x * k,     y * x * k + z * s, z * x * k - y * s, 0,
    x * y * k - z * s, c + y * y * k,     z * y * k + x * s, 0,
    x * z * k + y * s, y * z * k - x * s, c + z * z * k,     0,
    t[0], t[1], t[2], 1,
  ]);
}

/** The Moon's anchor: 384,400 km out along x, turned 0.4 rad about z. */
const TURN = 0.4;
const MOON_PLACE = rigid([0, 0, 1], TURN, [384_400_000, 0, 0]);

/**
 * The Earth anchor's axes to the Moon anchor's: the place's rotation
 * inverted, a turn of −0.4 rad about z (column vectors).
 */
function intoMoon(v: ArrayLike<number>): [number, number, number] {
  const c = Math.cos(TURN),
    s = Math.sin(TURN);
  return [c * v[0]! + s * v[1]!, -s * v[0]! + c * v[1]!, v[2]!];
}

/**
 * `actual` is `icrfToFixed` (row-major) turned into the Moon anchor's axes:
 * each of its columns, a celestial axis, turned.
 */
function expectTurned(
  actual: ArrayLike<number>,
  icrfToFixed: ArrayLike<number>,
): void {
  for (let j = 0; j < 3; j++) {
    const turned = intoMoon([
      icrfToFixed[j]!,
      icrfToFixed[3 + j]!,
      icrfToFixed[6 + j]!,
    ]);
    for (let i = 0; i < 3; i++) {
      expect(actual[i * 3 + j]).toBeCloseTo(turned[i]!, 14);
    }
  }
}

/** A body with air, so its view draws a sky: an Earth-shaped stand-in. */
const AIRY: Body = {
  name: "Airy",
  ellipsoid: Ellipsoid.WGS84,
  naifId: 999,
  atmosphere: EARTH.atmosphere!,
};

const word = (name: keyof typeof ViewLayout) => ViewLayout[name] / 4;

describe("a view on another body", () => {
  let engine: Engine;
  let world: World;
  let earth: AnchorHandle;
  let moon: AnchorHandle;
  const views: View[] = [];

  beforeEach(async () => {
    engine = await fakeEngine();
    engine.stop();
    world = engine.createWorld();
    earth = world.bodyAnchor(EARTH);
    moon = world.bodyAnchor(MOON);
    world.placeAnchor(moon, MOON_PLACE);
    // The sky's inputs, in the Earth anchor's axes.
    engine.sunDirection = v3.normalize(
      v3.vec3(),
      v3.set(v3.vec3(), 0.6, 0.3, 0.74),
    );
    const a = 0.3;
    engine.icrfToFixed = [
      1,
      0,
      0,
      0,
      Math.cos(a),
      -Math.sin(a),
      0,
      Math.sin(a),
      Math.cos(a),
    ];
    engine.moonPosition = new Float64Array([384_400_000, 0, 0]);
  });
  afterEach(() => {
    for (const view of views.splice(0)) {
      engine.removeView(view);
    }
    engine.removeWorld(world);
    vi.restoreAllMocks();
  });

  function addEarthView(): View {
    const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
    view.camera.lookAt(
      v3.vec3(6_378_137, 0, 0),
      0,
      -0.5,
      100_000,
      Ellipsoid.WGS84,
    );
    views.push(view);
    return view;
  }

  /** A view on `body`, its rig on `anchor`, 100 km above its surface on +x. */
  function addBodyView(body: Body, anchor: AnchorHandle): View {
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world,
      body,
    });
    engine.cameras.setRig(view, {
      position: { frame: anchor },
      orientation: { kind: "free" },
    });
    const r = body.ellipsoid.maximumRadius;
    view.camera.lookAt(v3.vec3(r, 0, 0), 0, -0.5, 100_000, body.ellipsoid);
    views.push(view);
    return view;
  }

  const blockOf = (view: View) => engine.raster.viewFrames.get(view)!.block!;

  it("a view on the Moon has the sun turned into its axes, its radii and its ENU", () => {
    addEarthView();
    const view = addBodyView(MOON, moon);
    engine.renderFrame();
    const block = blockOf(view);
    const sun = intoMoon(engine.sunDirection);
    for (let i = 0; i < 3; i++) {
      expect(block[word("sunDirection") + i]).toBeCloseTo(sun[i]!, 6);
    }
    for (let i = 0; i < 3; i++) {
      expect(block[word("bodyRadii") + i]).toBe(Math.fround(1_737_400));
    }
    // The Moon's ENU at the camera, whose position is in the Moon anchor:
    // east, up, south (`environmentFrame`).
    const position = engine.bodyCamera(view).position;
    const up = Ellipsoid.MOON.geodeticSurfaceNormal(position, v3.vec3())!;
    const east = v3.normalize(v3.vec3(), v3.set(v3.vec3(), -up[1]!, up[0]!, 0));
    const south = v3.cross(v3.vec3(), east, up);
    const axes = [east, up, south];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 3; i++) {
        expect(block[word("iblFrame") + k * 4 + i]).toBeCloseTo(
          axes[k]![i]!,
          6,
        );
      }
    }
  });

  it("turns the sun, the stars and the Moon in float64; a view on the Earth gets them as they are", () => {
    const earthView = addEarthView();
    const moonView = addBodyView(MOON, moon);
    engine.cameras.update();
    // On the Earth: the engine's own arrays, the same floats.
    const onEarth = viewSkyInputs(earthView, engine);
    expect(onEarth.sunDirection).toBe(engine.sunDirection);
    expect(onEarth.icrfToFixed).toBe(engine.icrfToFixed);
    expect(onEarth.moonPosition).toBe(engine.moonPosition);
    expect(onEarth.moonAxes).toBe(engine.moonAxes);
    // On the Moon: turned, and no Moon in its sky.
    const onMoon = viewSkyInputs(moonView, engine);
    const sun = intoMoon(engine.sunDirection);
    for (let i = 0; i < 3; i++) {
      expect(onMoon.sunDirection[i]).toBeCloseTo(sun[i]!, 14);
    }
    // Row-major: shading ← ICRF is (Moon ← Earth) · (Earth ← ICRF), so each
    // column of icrfToFixed is turned.
    expectTurned(onMoon.icrfToFixed, engine.icrfToFixed);
    expect(onMoon.moonPosition).toBeUndefined();
    expect(onMoon.moonAxes).toBeUndefined();
    // The engine's inputs are untouched.
    expect(onEarth.sunDirection).toBe(engine.sunDirection);
  });

  it("a view on a third body sees the Moon where it is, from there, with its default axes turned", () => {
    const airy = world.bodyAnchor(AIRY);
    world.placeAnchor(airy, rigid([0, 0, 1], TURN, [0, 0, 0]));
    const view = addBodyView(AIRY, airy);
    engine.cameras.update();
    const inputs = viewSkyInputs(view, engine);
    const at = intoMoon(engine.moonPosition!);
    for (let i = 0; i < 3; i++) {
      expect(inputs.moonPosition![i]).toBeCloseTo(at[i]!, 6);
    }
    // Its axes as the Earth sees them by default (its face toward the
    // Earth's center), turned with the rest.
    const meridian = intoMoon([-1, 0, 0]);
    for (let i = 0; i < 3; i++) {
      expect(inputs.moonAxes![i]).toBeCloseTo(meridian[i]!, 14);
    }
    expect(
      v3.dot(
        inputs.moonAxes!.subarray(0, 3) as unknown as v3.Vec3,
        inputs.moonAxes!.subarray(3, 6) as unknown as v3.Vec3,
      ),
    ).toBeCloseTo(0, 14);
  });

  it("a view on a body with air draws its sky and stars with the turned inputs", () => {
    const airy = world.bodyAnchor(AIRY);
    world.placeAnchor(airy, MOON_PLACE);
    const view = addBodyView(AIRY, airy);
    const sky = engine.raster.sky;
    const write = vi.spyOn(sky, "write");
    const stars = vi.spyOn(sky, "writeStars");
    const environment = vi.spyOn(sky, "encodeEnvironment");
    engine.renderFrame();
    const mine = engine.raster.viewFrames.get(view)!.sky;
    // Its lighting's environment is rebuilt under the turned sun too.
    const built = environment.mock.calls.find((c) => c[1] === mine)!;
    for (let i = 0; i < 3; i++) {
      expect(built[6][i]).toBeCloseTo(intoMoon(engine.sunDirection)[i]!, 14);
    }
    const call = write.mock.calls.find((c) => c[0] === mine)!;
    expect(call).toBeDefined();
    const sun = intoMoon(engine.sunDirection);
    for (let i = 0; i < 3; i++) {
      expect(call[6][i]).toBeCloseTo(sun[i]!, 14);
    }
    const rotation = stars.mock.calls.find((c) => c[0] === mine)![1];
    expectTurned(rotation, engine.icrfToFixed);
  });

  it("an Earth view's block is the same, float for float, with a Moon view beside it", () => {
    const earthView = addEarthView();
    engine.renderFrame();
    const before = Float32Array.from(blockOf(earthView));
    const sun = Float64Array.from(engine.sunDirection);
    addBodyView(MOON, moon);
    // Two ticks: what one view's turn leaves behind reaches the next tick.
    for (let tick = 0; tick < 2; tick++) {
      engine.renderFrame();
      const after = Float32Array.from(blockOf(earthView));
      // The seconds since the start move every tick, and the transitions'
      // duration follows the gap between renders (a loaded machine's are
      // longer): neither is the other view's doing.
      before[VIEW_TIME_WORD] = after[VIEW_TIME_WORD] = 0;
      before[VIEW_TRANSITION_WORD] = after[VIEW_TRANSITION_WORD] = 0;
      expect(after).toEqual(before);
    }
    // The engine's inputs are the Earth anchor's still.
    expect(engine.sunDirection).toEqual(sun);
  });

  it("a view on the Moon casts shadows by the sun where it is in the Moon's axes", () => {
    // Below the horizon at the camera in the Earth anchor's axes (x −0.18),
    // above it in the Moon's, turned 0.4 rad (x 0.22).
    engine.sunDirection = [Math.cos(1.75), Math.sin(1.75), 0];
    engine.moonPosition = undefined;
    const view = addBodyView(MOON, moon);
    view.shadows = true;
    engine.renderFrame();
    expect(engine.raster.viewFrames.get(view)!.shadowed).toBe(true);
    // And none by night there.
    engine.sunDirection = [Math.cos(1.75 + 1.4), Math.sin(1.75 + 1.4), 0];
    engine.renderFrame();
    expect(engine.raster.viewFrames.get(view)!.shadowed).toBe(false);
  });

  it("the Moon view renders a tick with no error and no sky pass", () => {
    const view = addBodyView(MOON, moon);
    const write = vi.spyOn(engine.raster.sky, "write");
    const stars = vi.spyOn(engine.raster.sky, "writeStars");
    expect(() => engine.renderFrame()).not.toThrow();
    // Only notices of what the fake device lacks.
    expect(engine.errors.filter((e) => e.kind !== "support")).toEqual([]);
    const mine = engine.raster.viewFrames.get(view)!.sky;
    expect(write.mock.calls.some((c) => c[0] === mine)).toBe(false);
    expect(stars.mock.calls.some((c) => c[0] === mine)).toBe(false);
  });

  it("its light list's sun has the light outside air, finite and positive", () => {
    const view = addBodyView(MOON, moon);
    const list = lightListFor(view, 16);
    expect(list.sunIlluminance).toBe(SOLAR_ILLUMINANCE);
    expect(Number.isFinite(list.sunIlluminance)).toBe(true);
    expect(list.sunIlluminance).toBeGreaterThan(0);
    // On the Earth the sun's light comes from the table, through the air.
    expect(lightListFor(addEarthView(), 16).sunIlluminance).toBe(-1);
  });

  it("the Earth's tilesets select for the Moon view with its camera in the Earth's anchor", () => {
    const view = addBodyView(MOON, moon);
    engine.cameras.update();
    const selection = selectionViews(engine, world, earth);
    expect(selection).toHaveLength(1);
    const expected = view.anchorCamera(earth);
    expect(Array.from(selection[0]!.position)).toEqual(
      Array.from(expected.position),
    );
    expect(Array.from(selection[0]!.direction)).toEqual(
      Array.from(expected.direction),
    );
    // About 384,400 km from the Earth's center, on the WGS 84 ellipsoid's terms.
    expect(selection[0]!.ellipsoid).toBe(Ellipsoid.WGS84);
    expect(v3.length(selection[0]!.position)).toBeGreaterThan(380_000_000);
  });
});
