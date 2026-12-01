// Where Dyno's viewer opens a sample (CS-1714): the starting places the
// sample list names, and the fit that moves in until a tileset's root passes
// the screen-space error. Pure numbers; no engine, no network.
import { describe, expect, it } from "vitest";
import { screenSpaceError as selectionError } from "../packages/core/src/streaming/Stepwise.ts";
import {
  ROOT_MARGIN,
  SAMPLE_PLACES,
  ZOOM_RANGE,
  framingRadius,
  placeFor,
  placeTarget,
  screenSpaceError,
} from "../bench/suite/views/sampleFraming.ts";

// A 60° vertical field of view on a 900 px high view: Dyno's viewer's.
const tanY = Math.tan(Math.PI / 6);
const viewportHeight = 900;

/** New York City buildings as CS-1702 found it: a city root, a small error. */
const city = {
  // The root's sphere, meters: a city.
  radius: 33_000,
  // Its top-level geometric error, meters: under 16 px from 86 km.
  rootError: 140,
  maxSse: 16,
  viewportHeight,
  tanY,
};

/** The distance from the camera to the root's nearest point, for a radius. */
const distanceAt = (radius: number, framed: number) =>
  ZOOM_RANGE * framed - radius;

describe("the screen-space error", () => {
  it("is the selection's own formula", () => {
    for (const [error, distance] of [
      [140, 52_800],
      [3, 40],
      [1_000, 1e6],
    ] as const) {
      expect(
        screenSpaceError(error, distance, viewportHeight, tanY),
      ).toBeCloseTo(
        selectionError(error, distance, {
          height: viewportHeight,
          sseDenominator: 2 * tanY,
        }),
        9,
      );
    }
  });
});

describe("a tileset whose root alone is under the error from the fitted distance", () => {
  it("is under the error where the fit puts the camera", () => {
    const fitted = city.radius * (ZOOM_RANGE - 1);
    expect(
      screenSpaceError(city.rootError, fitted, viewportHeight, tanY),
    ).toBeLessThan(city.maxSse);
  });

  it("moves in until the root is held at the margin over the error", () => {
    const framing = framingRadius(city);
    expect(framing.movedIn).toBe(true);
    expect(framing.radius).toBeLessThan(city.radius);
    const distance = distanceAt(city.radius, framing.radius);
    expect(
      screenSpaceError(city.rootError, distance, viewportHeight, tanY),
    ).toBeCloseTo(city.maxSse * ROOT_MARGIN, 6);
    // So the root passes (it refines and the view asks for tiles).
    expect(
      screenSpaceError(city.rootError, distance, viewportHeight, tanY),
    ).toBeGreaterThan(city.maxSse);
  });

  it("moves in further for a smaller error and a lower threshold", () => {
    const base = framingRadius(city).radius;
    expect(framingRadius({ ...city, rootError: 70 }).radius).toBeLessThan(base);
    expect(framingRadius({ ...city, maxSse: 8 }).radius).toBeGreaterThan(base);
  });

  it("never goes nearer than the root's own sphere", () => {
    const framing = framingRadius({ ...city, rootError: 0.001 });
    expect(framing.movedIn).toBe(true);
    expect(framing.radius * ZOOM_RANGE).toBeGreaterThanOrEqual(city.radius);
  });
});

describe("a tileset whose root passes the error at the fit", () => {
  it("keeps the fit", () => {
    const small = { ...city, radius: 500, rootError: 100 };
    const framing = framingRadius(small);
    expect(framing).toEqual({ radius: 500, movedIn: false });
  });

  it("keeps the fit when it can't tell (no error, no view, no field of view)", () => {
    for (const change of [
      { rootError: 0 },
      { rootError: Number.NaN },
      { viewportHeight: 0 },
      { tanY: 0 },
      { maxSse: 0 },
      { radius: 0 },
    ]) {
      expect(framingRadius({ ...city, ...change })).toEqual({
        radius: change.radius ?? city.radius,
        movedIn: false,
      });
    }
  });
});

describe("the samples' starting places", () => {
  it("name a place on Earth, a camera range and a look", () => {
    for (const [id, place] of Object.entries(SAMPLE_PLACES)) {
      expect(place.frame, id).toBe("enu");
      expect(Math.abs(place.latitude), id).toBeLessThanOrEqual(90);
      expect(Math.abs(place.longitude), id).toBeLessThanOrEqual(180);
      expect(Number.isFinite(place.height), id).toBe(true);
      expect(place.range, id).toBeGreaterThan(0);
      expect(place.pitch, id).toBeGreaterThanOrEqual(-90);
      expect(place.pitch, id).toBeLessThanOrEqual(90);
    }
  });

  it("give New York City buildings one in Midtown", () => {
    const place = placeFor({ kind: "ion", asset: 75343 });
    expect(place).toBeDefined();
    // Over Manhattan.
    expect(place!.longitude).toBeGreaterThan(-74.1);
    expect(place!.longitude).toBeLessThan(-73.9);
    expect(place!.latitude).toBeGreaterThan(40.6);
    expect(place!.latitude).toBeLessThan(40.9);
    // Close: hundreds of meters, not the tens of kilometers a fit gives.
    expect(place!.range).toBeLessThan(1000);
    expect(place!.pitch).toBeLessThan(0);
  });

  it("are none for sources that frame themselves", () => {
    expect(placeFor({ kind: "ion", asset: 40866 })).toBeUndefined();
    expect(placeFor({ kind: "city" })).toBeUndefined();
    expect(
      placeFor({ kind: "model", path: "Box/glTF/Box.gltf" }),
    ).toBeUndefined();
  });

  it("hand `zoomTo` radians and the radius its range comes from", () => {
    const target = placeTarget(SAMPLE_PLACES["75343"]!);
    expect(target.radius * ZOOM_RANGE).toBeCloseTo(
      SAMPLE_PLACES["75343"]!.range,
      9,
    );
    expect(target.heading).toBeCloseTo(
      (SAMPLE_PLACES["75343"]!.heading * Math.PI) / 180,
      9,
    );
    expect(target.pitch).toBeLessThan(0);
  });
});
