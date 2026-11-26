// What each built-in curvilinear transform states of its accuracy, per
// descriptor (decisions CS-1016 and CS-1323). Exactness is declared, never
// inferred: projections, conversions and display deformations say 0 m; a
// velocity model, a lens and a fitted lattice model something measured, so
// they read as unstated unless the constructor is given a σ. `heightOffset`
// states nothing unless told, as the owner answered.
import { describe, expect, it } from "vitest";
import {
  bendDescriptor,
  bumpDescriptor,
  lattice,
  latticeDescriptor,
  radialDistortion,
  radialDistortionDescriptor,
  scaleAboutDescriptor,
  scaleAlongAxesDescriptor,
  taperDescriptor,
  twistDescriptor,
  velocityModel,
  velocityModelDescriptor,
} from "../packages/core/src/transforms/index.ts";
import { corridorUnrollDescriptor } from "../packages/core/src/transforms/corridorUnroll.ts";
import { edgeOf } from "../packages/core/src/transforms/descriptor.ts";
import {
  flattenDescriptor,
  geocentricToGeographicDescriptor,
  geographicToGeocentricDescriptor,
  heightOffsetDescriptor,
  heightOffsetEdge,
  lambertConformalConicDescriptor,
  lambertConformalConicToGeographicDescriptor,
  transverseMercatorDescriptor,
  transverseMercatorToGeographicDescriptor,
  verticalExaggerationDescriptor,
  webMercatorDescriptor,
  webMercatorToGeographicDescriptor,
} from "../packages/core/src/georeference/index.ts";
import { heightOffset } from "../packages/core/src/georeference/heightCurvilinearMaps.ts";
import { curvilinearFrame } from "../packages/frames/src/curvilinearFrame.ts";
import { createFrameCatalog } from "../packages/frames/src/catalog.ts";
import { createFramesResolver } from "../packages/frames/src/resolver.ts";
import { isUnstated } from "../packages/frames/src/frameAccuracy.ts";
import { liveEdge } from "../packages/core/src/transforms/liveEdge.ts";
import { syntheticFrameData } from "./syntheticFrames.ts";

const SECONDS = Date.UTC(2000, 0, 1, 12) / 1000;
const TRIANGLE = [
  [8, 46],
  [8.1, 46],
  [8, 46.1],
] as const;

describe("each descriptor declares its own exactness", () => {
  const exact = {
    twist: twistDescriptor,
    bend: bendDescriptor,
    taper: taperDescriptor,
    bump: bumpDescriptor,
    scaleAbout: scaleAboutDescriptor,
    scaleAlongAxes: scaleAlongAxesDescriptor,
    verticalExaggeration: verticalExaggerationDescriptor(),
    geographicToGeocentric: geographicToGeocentricDescriptor(),
    geocentricToGeographic: geocentricToGeographicDescriptor(),
    webMercator: webMercatorDescriptor(),
    webMercatorToGeographic: webMercatorToGeographicDescriptor(),
    transverseMercator: transverseMercatorDescriptor(),
    transverseMercatorToGeographic: transverseMercatorToGeographicDescriptor(),
    lambertConformalConic: lambertConformalConicDescriptor(),
    lambertConformalConicToGeographic:
      lambertConformalConicToGeographicDescriptor(),
    flatten: flattenDescriptor(TRIANGLE),
    corridorUnroll: corridorUnrollDescriptor({
      polyline: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
    }),
  };

  it.each(Object.entries(exact))(
    "%s (a projection, conversion or display deformation) states 0 m",
    (_name, descriptor) => {
      expect(descriptor.accuracy).toBe(0);
      expect(edgeOf(descriptor).spec.accuracy).toBe(0);
    },
  );

  const measured = {
    velocityModel: velocityModelDescriptor,
    radialDistortion: radialDistortionDescriptor,
    lattice: latticeDescriptor([1, 1, 1]),
    heightOffset: heightOffsetDescriptor(),
  };

  it.each(Object.entries(measured))(
    "%s (it models something measured) states none",
    (_name, descriptor) => {
      expect(descriptor.accuracy).toBeUndefined();
      expect(edgeOf(descriptor).spec.accuracy).toBeUndefined();
    },
  );
});

describe("velocityModel, radialDistortion and a lattice", () => {
  it("read as unstated unless a σ is given, and 0 is a declared exact", () => {
    for (const make of [
      (accuracy?: number) =>
        velocityModel({
          v0: 2000,
          ...(accuracy !== undefined && { accuracy }),
        }),
      (accuracy?: number) =>
        radialDistortion({
          k1: 0.1,
          ...(accuracy !== undefined && { accuracy }),
        }),
      (accuracy?: number) =>
        lattice({
          degree: [1, 1, 1],
          ...(accuracy !== undefined && { accuracy }),
        }),
    ]) {
      expect(make().spec.accuracy).toBeUndefined();
      expect(make(2.5).spec.accuracy).toBe(2.5);
      expect(make(0).spec.accuracy).toBe(0);
      expect(() => make(-1)).toThrow(RangeError);
      expect(() => make(Number.NaN)).toThrow(RangeError);
    }
  });

  it("a frame over one states none, and over one with a σ states it", () => {
    const catalog = createFrameCatalog({ data: syntheticFrameData() });
    const itrf = catalog.get("ITRF");
    const instant = createFramesResolver(catalog).instant(SECONDS);
    const bare = curvilinearFrame(
      "bare",
      itrf,
      liveEdge(velocityModel({ v0: 2000 }), { description: "v" }),
    );
    expect(isUnstated(bare.accuracy(instant))).toBe(true);
    const stated = curvilinearFrame(
      "stated",
      itrf,
      liveEdge(velocityModel({ v0: 2000, accuracy: 12 }), { description: "v" }),
    );
    expect(stated.accuracy(instant).meters).toBe(12);
  });
});

describe("heightOffset", () => {
  it("states nothing unless told: 0 declares a lift exact, a σ says how well a measured shift is known", () => {
    expect(heightOffsetEdge({ offset: 10 }).spec.accuracy).toBeUndefined();
    expect(heightOffsetEdge({ offset: 10, accuracy: 0 }).spec.accuracy).toBe(0);
    expect(heightOffsetEdge({ offset: 10, accuracy: 0.3 }).spec.accuracy).toBe(
      0.3,
    );
    expect(heightOffset(10).accuracy).toBeUndefined();
    expect(heightOffset(10, { accuracy: 0 }).accuracy).toMatchObject({
      sigma: 0,
    });
    const shifted = heightOffset(10, { accuracy: 0.3 });
    expect(shifted.accuracy).toEqual({ sigma: 0.3 });
    // The graph step the compiler takes carries the same figure, or none.
    expect(shifted.curvilinear?.accuracy).toBe(0.3);
    expect(heightOffset(10).curvilinear?.accuracy).toBeUndefined();
    expect(() => heightOffset(10, { accuracy: -1 })).toThrow(RangeError);
  });

  it("a frame over it is unstated by default, exact at 0 and the σ when given", () => {
    const catalog = createFrameCatalog({ data: syntheticFrameData() });
    const itrf = catalog.get("ITRF");
    const instant = createFramesResolver(catalog).instant(SECONDS);
    expect(
      isUnstated(
        curvilinearFrame("lift", itrf, heightOffset(10)).accuracy(instant),
      ),
    ).toBe(true);
    expect(
      curvilinearFrame(
        "exact",
        itrf,
        heightOffset(10, { accuracy: 0 }),
      ).accuracy(instant).byDefinition,
    ).toBe(true);
    expect(
      curvilinearFrame(
        "datum",
        itrf,
        heightOffset(10, { accuracy: 0.3 }),
      ).accuracy(instant).meters,
    ).toBe(0.3);
  });
});
