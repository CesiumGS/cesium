import { Ellipsoid } from "../math/ellipsoid.ts";
import {
  EARTH as EARTH_ATMOSPHERE,
  solarIlluminanceOutside,
  type AtmosphereParameters,
} from "../atmosphere/model.ts";

/**
 * A planetary body: its shape and its atmosphere, if it has one (
 * docs/design/bodies-frames-and-engineering-coordinates.md). Views see a body's sky and light (`View.body`); content will
 * belong to a body (a tileset's `3DTILES_ellipsoid`, or 3D Tiles 2.0's
 * georeference), each in its own fixed frame. Earth only for now: the
 * engine builds Earth's atmosphere; the Moon has none, and Mars's is not
 * modeled yet (a black sky).
 */
export interface Body {
  readonly name: string;
  /** The reference ellipsoid: heights, normals, the horizon. */
  readonly ellipsoid: Ellipsoid;
  /**
   * Its NAIF integer id (399 Earth, 301 Moon, 499 Mars), which names the body's fixed
   * frame in the frame tree (`Frames.bodyFixed`).
   */
  readonly naifId?: number;
  /** Its atmosphere; none: a black sky and the sun's light unfiltered. */
  readonly atmosphere?: Readonly<AtmosphereParameters>;
  /**
   * The lowest and highest terrain, m above the ellipsoid: a span above the
   * band is clear of terrain and one below it is blocked, with no tiles
   * (plan 5b's call 30).
   */
  readonly terrainBand?: { readonly min: number; readonly max: number };
}

/**
 * The sun's illuminance at the Earth's distance outside any atmosphere,
 * lux (132.5 klx): the sunlight on a body without one.
 */
export const SOLAR_ILLUMINANCE = solarIlluminanceOutside();

/** The Earth: WGS84 and Bruneton's clear-sky atmosphere. */
export const EARTH: Body = {
  name: "Earth",
  ellipsoid: Ellipsoid.WGS84,
  naifId: 399,
  atmosphere: EARTH_ATMOSPHERE,
  // The Challenger Deep (Mariana Trench) to Everest's summit, rounded out.
  // Gardner et al. 2014's deepest sounding of the Deep is 10,984 ± 25 m (95%)
  // at 11.3299° N, 142.1993° E (Marine Geodesy 37(1), abstract at
  // https://scholars.unh.edu/ccom/1142, read 2026-12-05). It is not the
  // deepest figure published: NOAA's accepted maximum is 10,995 ± 10 m,
  // CCOM's preliminary 2011 figure 10,994 ± 40 m (2σ), and Vityaz 1957
  // 11,033 ± 49 m, an outlier (all from Wikipedia's Challenger Deep article,
  // read 2026-12-05: a secondary source, the primaries unread). The floor
  // must also hold against the heights a terrain source serves, which can
  // lie below any one sounding. The Gardner figures below are the ones
  // worked through.
  // EGM2008's geoid height there is +34.36 m (GeographicLib's GeoidEval,
  // https://geographiclib.sourceforge.io/cgi-bin/GeoidEval, read
  // 2026-12-05), so measured from mean sea level, taken as the geoid, it
  // lies about 10,950 m below the ellipsoid: the -11,000 m minimum leaves
  // about 50 m, and 25 m at the 95% limit (about 500 m and 250 m as drawn
  // under a ×10 exaggeration). A second source, Stewart and Jamieson 2019
  // (Earth-Science Reviews 197, https://doi.org/10.1016/j.earscirev.2019.102896,
  // abstract read 2026-12-05), has 10,925 m at 11.332° N, 142.202° E,
  // about 110 m above the minimum. Neither abstract names the surface its
  // depth is measured from: from the ellipsoid, the first figure's 95% limit
  // would lie 9 m below the minimum. The horizon occluder's floor stands on
  // this number (`globe/bodyOccluder.ts`), and takes the chord dip of the
  // drawn meshes off separately.
  terrainBand: { min: -11_000, max: 9_000 },
};

/** The Moon: a 1,737.4 km sphere and no atmosphere (a black sky). */
export const MOON: Body = {
  name: "Moon",
  ellipsoid: Ellipsoid.MOON,
  naifId: 301,
  // The lunar datum is the 1,737.4 km sphere: the South Pole-Aitken floor to the highest rim, rounded out.
  terrainBand: { min: -9_200, max: 10_800 },
};

/**
 * Mars: the IAU's triaxial ellipsoid, 3,396.19 km by 3,396.19 km by 3,376.20
 * km (the equatorial and polar radii, `BODY499_RADII` in NAIF's
 * `pck00011.tpc`, which takes them from the Report of the IAU Working Group
 * on Cartographic Coordinates and Rotational Elements: 2015, Archinal et al.,
 * Celestial Mechanics and Dynamical Astronomy 130, 22, 2018). NAIF says the
 * report gives north (3,373.19 km) and south (3,379.21 km) polar radii and
 * that it uses their average; 3,376.20 km is that mean. The figure is what a
 * Mars tileset's `3DTILES_ellipsoid` declares.
 *
 * Mars is a known body for content only: a tileset on it loads on this
 * ellipsoid, with its horizon and selection there. A view on it (`View.body`)
 * is a placeholder. Its sky is black (no atmosphere is modeled), but its
 * light is the Earth's: the sun's direction is the Earth's, in Earth-fixed
 * axes, and its strength the Earth's distance's (`SOLAR_ILLUMINANCE`), about
 * 2.3 times too bright at Mars. Adding a view on it reports that once
 * (`Engine.errors`, kind "support"). CS-202 turns the sun's direction into the
 * body's axes; CS-1339 sets its strength by the body's distance and removes
 * that report. The frame tree has no Mars fixed frame
 * either (`Frames.bodyFixed` throws for NAIF id 499).
 */
export const MARS: Body = {
  name: "Mars",
  ellipsoid: new Ellipsoid(3_396_190, 3_396_190, 3_376_200),
  naifId: 499,
  // A margin, not a measured extreme. MOLA's extremes are -8,200 m (Hellas
  // Planitia's floor) and +21,300 m (Olympus Mons's summit) above the Mars
  // areoid (NASA PDS Geosciences Node, "The Whole MOLA Catalog",
  // https://pgda.gsfc.nasa.gov/products/62), and the areoid is not this
  // ellipsoid. The offset between them is not cited here, so the band takes
  // 2.8 km below and 2.7 km above those extremes to cover it, and a span
  // outside the band is clear of terrain only if that offset is smaller.
  terrainBand: { min: -11_000, max: 24_000 },
};

/** @internal Names a body by its name and NAIF id (`World.bodyAnchor`). */
export function bodyKey(body: Body): string {
  return `${body.name}\u0000${body.naifId ?? ""}`;
}
