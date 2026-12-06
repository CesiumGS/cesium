// Engineering frames on NOAA's tidal datums (CS-1745): MLLW depth (EPSG:5866)
// and MHW height (5868) over NAD83(2011) / UTM zone 18N (6347), through PROJ
// (GEOID18, from the store's `grids/`) and surfaces made here. The surfaces
// are a fixture, not NOAA's, so the checks are of the chain: PROJ relates
// NAVD88 height to the ellipsoid, the surfaces take it to the datum, and the
// accuracy is the region's published uncertainty. `npm run test:data` runs it,
// after `npm run setup`.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { framesDataDirectory } from "../../scripts/frameData.mjs";
import type { CrsRef } from "../../packages/crs/src/engineering/crs.ts";
import {
  EngineeringFrame,
  type EngineeringFrameDefinition,
} from "../../packages/crs/src/engineering/EngineeringFrame.ts";
import {
  gridSource,
  loadGrids,
  loadedGrids,
  loadProj,
} from "../../packages/crs/src/engineering/proj.ts";
import {
  parseGtx,
  tidalSurfaces,
  type GtxGrid,
} from "../../packages/crs/src/engineering/tidal.ts";
import type { ProjApi } from "../../packages/crs/src/engineering/projApi.ts";
import { EARTH } from "../../packages/core/src/scene/Body.ts";
import { gtxBytes } from "../tidalFixture.ts";

const base = `${join(framesDataDirectory(), "proj")}/`;
const grids = `${join(framesDataDirectory(), "grids")}/`;
const GEOID18 = "us_noaa_g2018u0.tif";

let shared: Promise<ProjApi> | undefined;
const setup = () => (shared ??= loadProj({ base, grids: [] }));
const gridsSource = () => gridSource({ base: grids });

const NAVD88: CrsRef = {
  format: "wkid",
  authority: "EPSG",
  wkid: 6347,
  vcsWkid: 5703,
};
const MLLW: CrsRef = { ...NAVD88, vcsWkid: 5866 };
const MHW: CrsRef = { ...NAVD88, vcsWkid: 5868 };

/** A fixture region around New York Harbor: 74.0°W to 73.0°W, 40°N to 41°N, 0.05° apart. */
function region(sigma = 0.094, west = 286, name = "Fixture01_8301") {
  const g = (value: number): GtxGrid =>
    parseGtx(
      gtxBytes({
        south: 40,
        west,
        dLat: 0.05,
        dLon: 0.05,
        rows: 21,
        cols: 21,
        at: () => value,
      }),
    );
  return {
    name,
    sigma,
    tss: g(0.1),
    datums: { MLLW: g(-0.8), MHW: g(0.6) },
  };
}
const surfaces = tidalSurfaces([region()]);
// tss - MLLW = 0.9 m: MLLW lies 0.9 m below NAVD88 here. tss - MHW = -0.5 m.
const MLLW_BELOW_NAVD88 = 0.9;
const MHW_ABOVE_NAVD88 = 0.5;

const frameOf = (
  crs: CrsRef,
  extra: Partial<EngineeringFrameDefinition> = {},
): EngineeringFrameDefinition => ({
  name: "New York Harbor",
  body: EARTH,
  crs,
  ...extra,
});

/** UTM 18N coordinates of a longitude and latitude, by the NAVD88 frame's own inverse. */
function utm(P: ProjApi, lon: number, lat: number): [number, number] {
  const navd88 = EngineeringFrame.create(frameOf(NAVD88), P);
  const [e, n] = navd88.operation.inverse([lon, lat, 0]);
  return [e!, n!];
}

describe("a tidal datum without GEOID18 loaded", () => {
  // First in the file: PROJ is loaded once per process and a loaded grid
  // stays loaded, so these run before any test here loads GEOID18 (as
  // gridLoad.test.ts's first test does); `bare` fails if one already has.
  const bare = async () => {
    const P = await loadProj({ base, grids: [] });
    expect(loadedGrids(P).has(GEOID18)).toBe(false);
    return P;
  };

  it("never takes a ballpark with a geoidFallback, even with allowBallpark: it throws, naming the grid", async () => {
    const P = await bare();
    const make = () =>
      EngineeringFrame.create(
        frameOf(MLLW, {
          tidalSurfaces: surfaces,
          geoidFallback: "EGM96",
          allowBallpark: true,
        }),
        P,
      );
    expect(make).toThrow(/us_noaa_g2018u0\.tif/);
    expect(make).toThrow(
      /geoidFallback "EGM96" doesn't apply under tidalSurfaces: NOAA's offsets are from NAVD88/,
    );
    expect(make).toThrow(
      /a frame with a geoidFallback never takes a ballpark, allowBallpark or not/,
    );
    // Nor does PROJ's error suggest one: the declared geoidFallback still
    // rules out a ballpark after the tidal plan drops it (CS-1744).
    expect(make).not.toThrow(/pass allowBallpark: true/);
    expect(loadedGrids(P).has(GEOID18)).toBe(false);
  });

  it("throws the same way with a geoidFallback alone", async () => {
    const P = await bare();
    const make = () =>
      EngineeringFrame.create(
        frameOf(MLLW, { tidalSurfaces: surfaces, geoidFallback: "EGM2008" }),
        P,
      );
    expect(make).toThrow(/us_noaa_g2018u0\.tif/);
    expect(make).toThrow(
      /geoidFallback "EGM2008" doesn't apply under tidalSurfaces/,
    );
    expect(make).not.toThrow(/allowBallpark or not/);
    expect(make).not.toThrow(/pass allowBallpark: true/);
  });

  it("on a horizontal CRS GEOID18 isn't defined on, gives call 11's diagnosis without suggesting allowBallpark", async () => {
    const P = await bare();
    // WGS 84 / UTM zone 18N: PROJ relates NAVD88 height to it only by
    // ballparks, so call 11's diagnosis speaks, and with a geoidFallback
    // declared it doesn't suggest allowBallpark either (CS-1744).
    const make = () =>
      EngineeringFrame.create(
        frameOf(
          { ...MLLW, wkid: 32618 },
          {
            tidalSurfaces: surfaces,
            geoidFallback: "EGM96",
            allowBallpark: true,
          },
        ),
        P,
      );
    expect(make).toThrow(/which a frame with a geoidFallback never takes/);
    expect(make).toThrow(/allowBallpark or not/);
    expect(make).not.toThrow(/pass allowBallpark: true/);
  });

  it("takes the ballpark with allowBallpark and no geoidFallback, with no accuracy, and says why", async () => {
    const P = await bare();
    const frame = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces, allowBallpark: true }),
      P,
    );
    expect(frame.operation.ballpark).toBe(true);
    expect(frame.operation.accuracy).toBeUndefined();
    expect(frame.operation.accuracyNote).toMatch(
      /a ballpark that ignores the geoid, so NOAA's 0\.094 m alone isn't taken/,
    );
    expect(frame.tidal!.datum).toBe("MLLW");
  });
});

describe("a tidal datum from NOAA's surfaces: MLLW depth over NAD83(2011) / UTM 18N", () => {
  it("is PROJ's NAVD88 height with the datum's offset: MLLW's own level is 0.9 m below NAVD88's zero here", async () => {
    const P = await setup();
    await loadGrids(P, await gridsSource(), [GEOID18]);
    const [e, n] = utm(P, -73.5, 40.5);
    const navd88 = EngineeringFrame.create(frameOf(NAVD88), P);
    const mllw = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      P,
    );

    // A depth of 0 is MLLW itself; the NAVD88 height there is -0.9 m.
    const at = mllw.operation.forward([e, n, 0]);
    const reference = navd88.operation.forward([e, n, -MLLW_BELOW_NAVD88]);
    // (The fixture's grids are float32, so the offsets are good to 1e-7 m.)
    for (let i = 0; i < 3; i++) {
      expect(at[i]).toBeCloseTo(reference[i]!, 6);
    }
    // A depth of 2 m points down: 2 m lower.
    const deep = mllw.operation.forward([e, n, 2]);
    expect(deep[2]).toBeCloseTo(reference[2]! - 2, 6);
    // The geoid is real: GEOID18 is some -30 m here, not a ballpark's zero.
    expect(reference[2]! + MLLW_BELOW_NAVD88).toBeLessThan(-25);

    expect(mllw.units.verticalDirection).toBe("down");
    expect(mllw.tidal).toEqual({
      datum: "MLLW",
      replacedVertical: 5866,
      sigma: 0.094,
    });
    expect(mllw.fallback).toBeUndefined();
    expect(mllw.proj).toBe(P);
  });

  it("states PROJ's accuracy and NOAA's uncertainty together, and credits NOAA", async () => {
    const P = await setup();
    const navd88 = EngineeringFrame.create(frameOf(NAVD88), P);
    // PROJ's figure for NAVD88 height to WGS 84 holds about 2 m for NAD83(2011) to WGS 84:
    // NOAA's 0.094 m alone would claim far more than the chain supports.
    const projAccuracy = navd88.operation.accuracy!;
    expect(projAccuracy).toBeGreaterThan(1);
    const mllw = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      P,
    );
    expect(mllw.operation.accuracy).toBeCloseTo(
      Math.hypot(projAccuracy, 0.094),
      12,
    );
    expect(mllw.operation.accuracy).toBeGreaterThan(projAccuracy);
    expect(mllw.operation.ballpark).toBe(false);
    expect(mllw.operation.grids).toEqual([GEOID18]);
    expect(mllw.operation.description).toMatch(
      /then MLLW from NOAA's VDatum surfaces/,
    );
    expect(mllw.coordinates.credits.at(-1)).toBe(surfaces.credit);
    expect(mllw.coordinates.credits.at(-1)).toMatch(/NOAA\/NOS VDatum/);
  });

  it("states the largest published uncertainty of the regions in the area of interest", async () => {
    const P = await setup();
    const far = region(0.171, 250, "Far01_8301");
    const both = tidalSurfaces([region(), far]);
    const projAccuracy = EngineeringFrame.create(frameOf(NAVD88), P).operation
      .accuracy!;
    const wide = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: both }),
      P,
    );
    expect(wide.tidal!.sigma).toBe(0.171);
    expect(wide.operation.accuracy).toBeCloseTo(
      Math.hypot(projAccuracy, 0.171),
      12,
    );
    const here = EngineeringFrame.create(
      frameOf(MLLW, {
        tidalSurfaces: both,
        areaOfInterest: { west: -73.9, south: 40.1, east: -73.1, north: 40.9 },
      }),
      P,
    );
    expect(here.operation.accuracy).toBeCloseTo(
      Math.hypot(projAccuracy, 0.094),
      12,
    );
    expect(here.tidal!.sigma).toBe(0.094);
    expect(() =>
      EngineeringFrame.create(
        frameOf(MLLW, {
          tidalSurfaces: both,
          areaOfInterest: { west: -100, south: 10, east: -99, north: 11 },
        }),
        P,
      ),
    ).toThrow(
      /none of the loaded VDatum regions has MLLW within the area of interest/,
    );
  });

  it("round-trips, through the design's own coordinates", async () => {
    const P = await setup();
    const mllw = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      P,
    );
    const [e, n] = utm(P, -73.4, 40.7);
    for (const depth of [0, 3.5, -2]) {
      const geodetic = mllw.operation.forward([e, n, depth]);
      const back = mllw.operation.inverse(geodetic);
      expect(back[0]).toBeCloseTo(e, 5);
      expect(back[1]).toBeCloseTo(n, 5);
      expect(back[2]).toBeCloseTo(depth, 6);
    }
  });

  it("gives an MHW height up, 0.5 m above NAVD88's zero here", async () => {
    const P = await setup();
    const [e, n] = utm(P, -73.5, 40.5);
    const navd88 = EngineeringFrame.create(frameOf(NAVD88), P);
    const mhw = EngineeringFrame.create(
      frameOf(MHW, { tidalSurfaces: surfaces }),
      P,
    );
    expect(mhw.units.verticalDirection).toBe("up");
    expect(mhw.tidal!.datum).toBe("MHW");
    // MHW height 0 is NAVD88 height -(tss - mhw) = +0.5.
    expect(mhw.operation.forward([e, n, 0])[2]).toBeCloseTo(
      navd88.operation.forward([e, n, MHW_ABOVE_NAVD88])[2]!,
      6,
    );
    expect(mhw.operation.forward([e, n, 1])[2]).toBeCloseTo(
      navd88.operation.forward([e, n, MHW_ABOVE_NAVD88 + 1])[2]!,
      6,
    );
  });

  it("works for the design's grid factors", async () => {
    const P = await setup();
    const mllw = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      P,
    );
    const [e, n] = utm(P, -73.5, 40.5);
    const factors = mllw.coordinates.gridFactors([e, n, 0]);
    expect(factors.pointScale).toBeGreaterThan(0.9995);
    expect(factors.pointScale).toBeLessThan(1.0005);
    expect(Number.isFinite(factors.combinedFactor)).toBe(true);
  });

  it("throws, naming the datum and the place, for a position no loaded region covers", async () => {
    const P = await setup();
    const mllw = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      P,
    );
    // About 200 km east of the fixture region (west of 73°W).
    const [e, n] = utm(P, -70.5, 40.5);
    expect(() => mllw.operation.forward([e, n, 0])).toThrow(RangeError);
    expect(() => mllw.operation.forward([e, n, 0])).toThrow(
      /MLLW is unavailable at -70\.5/,
    );
  });

  it("the geoid fallback doesn't apply to it: the surfaces are the datum's own", async () => {
    const P = await setup();
    const frame = EngineeringFrame.create(
      frameOf(MLLW, { tidalSurfaces: surfaces, geoidFallback: "EGM96" }),
      P,
    );
    expect(frame.fallback).toBeUndefined();
    expect(frame.tidal!.datum).toBe("MLLW");
    expect(frame.operation.grids).toEqual([GEOID18]);
  });

  it("carries NOAA's caveats for the regions in the area into frame.tidal and the description", async () => {
    const P = await setup();
    await loadGrids(P, await gridsSource(), [GEOID18]);
    const caveat =
      "NOAA's VDatum page names an identified error in this region's grids.";
    const noted = tidalSurfaces([
      { ...region(), note: caveat },
      region(0.12, 250, "Far01_8301"),
    ]);
    const here = EngineeringFrame.create(
      frameOf(MLLW, {
        tidalSurfaces: noted,
        areaOfInterest: { west: -73.9, south: 40.1, east: -73.1, north: 40.9 },
      }),
      P,
    );
    expect(here.tidal!.notes).toEqual([`Fixture01_8301: ${caveat}`]);
    expect(here.operation.description).toContain(
      `NOAA's caveats: Fixture01_8301: ${caveat}`,
    );
    // Outside the noted region's extent, no caveat.
    const far = EngineeringFrame.create(
      frameOf(MLLW, {
        tidalSurfaces: noted,
        areaOfInterest: {
          west: -109.9,
          south: 40.1,
          east: -109.1,
          north: 40.9,
        },
      }),
      P,
    );
    expect(far.tidal).not.toHaveProperty("notes");
    expect(far.operation.description).not.toContain("caveats");
  });

  it("refuses a pinned pipeline, and surfaces that aren't surfaces", async () => {
    const P = await setup();
    expect(() =>
      EngineeringFrame.create(
        frameOf(MLLW, { tidalSurfaces: surfaces, pipeline: "+proj=noop" }),
        P,
      ),
    ).toThrow(/tidalSurfaces doesn't apply to a pinned pipeline/);
    expect(() =>
      EngineeringFrame.create(frameOf(MLLW, { tidalSurfaces: {} as never }), P),
    ).toThrow(/tidalSurfaces must be what tidalSurfaces\(\)/);
  });

  it("is ignored for a CRS that names no tidal datum", async () => {
    const P = await setup();
    const frame = EngineeringFrame.create(
      frameOf(NAVD88, { tidalSurfaces: surfaces }),
      P,
    );
    expect(frame.tidal).toBeUndefined();
    expect(frame.operation.accuracy).toBe(
      EngineeringFrame.create(frameOf(NAVD88), P).operation.accuracy,
    );
    expect(frame.coordinates.credits).not.toContain(surfaces.credit);
  });
});

describe("load fetches the geoid grid the NAVD88 height needs, and credits both", () => {
  it("MLLW depth, with the surfaces", async () => {
    const P = await loadProj({ base, grids: [] });
    const source = await gridsSource();
    const frame = await EngineeringFrame.load(
      frameOf(MLLW, { tidalSurfaces: surfaces }),
      { proj: P, grids: source },
    );
    expect(loadedGrids(P).has(GEOID18)).toBe(true);
    expect(frame.tidal!.sigma).toBe(0.094);
    expect(frame.gridCredits).toEqual([
      source.catalog.credit(GEOID18),
      surfaces.credit,
    ]);
  });
});

describe("a tidal datum without the surfaces is unavailable, and says what to run", () => {
  it("create and load throw, saying so, after the old message about PROJ-data", async () => {
    const P = await setup();
    const make = () => EngineeringFrame.create(frameOf(MLLW), P);
    expect(make).toThrow(
      /MLLW depth: no PROJ-data grid relates it to the ellipsoid/,
    );
    expect(make).toThrow(
      /MLLW is unavailable, run setup with its flag \(npm run setup -- --tidal\) and pass the surfaces it fetched as tidalSurfaces\.$/,
    );
    const source = await gridsSource();
    await expect(
      EngineeringFrame.load(frameOf(MLLW), { proj: P, grids: source }),
    ).rejects.toThrow(/MLLW is unavailable, run setup with its flag/);
  });

  it("says it for each of the four datums, and not for another vertical CRS", async () => {
    const P = await setup();
    for (const [wkid, datum] of [
      [5866, "MLLW"],
      [5867, "MLW"],
      [5868, "MHW"],
      [5869, "MHHW"],
    ] as const) {
      expect(() =>
        EngineeringFrame.create(frameOf({ ...NAVD88, vcsWkid: wkid }), P),
      ).toThrow(new RegExp(`${datum} is unavailable, run setup with its flag`));
    }
    // A CRS PROJ can't relate for another reason doesn't get the sentence.
    const other = () =>
      EngineeringFrame.create(
        frameOf({
          format: "wkid",
          authority: "EPSG",
          wkid: 32611,
          vcsWkid: 5703,
        }),
        P,
      );
    expect(other).toThrow(
      /NAVD88 height: its grids are defined on NAD83\(2011\)/,
    );
    expect(other).not.toThrow(/run setup with its flag/);
  });

  it("allowBallpark still accepts the ballpark, with no accuracy", async () => {
    const P = await setup();
    const frame = EngineeringFrame.create(
      frameOf(MLLW, { allowBallpark: true }),
      P,
    );
    expect(frame.operation.ballpark).toBe(true);
    expect(frame.operation.accuracy).toBeUndefined();
  });
});
