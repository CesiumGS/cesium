/**
 * Where Dyno's viewer puts the camera when it opens a sample (CS-1714).
 *
 * Two rules, in this order:
 *
 * 1. A sample that names a starting place (`SAMPLE_PLACES`) opens there.
 * 2. Any other tileset opens framed where its tiles draw: the view fits the
 *    tileset, then moves in until the tileset's root passes the screen-space
 *    error, so the first frame asks for tiles (`framingRadius`).
 *
 * Both are Dyno's own choices for its sample list. They are not the engine's
 * frame or fly-to behavior for a host application.
 */
import type { Source } from "./viewerHost.ts";

/**
 * A starting place for a sample: a point and how the camera looks at it.
 *
 * The camera orbits the point (`longitude`, `latitude`, `height`) at `range`,
 * looking at it along `heading` and `pitch`. The reference frame is named by
 * `frame`: "enu" is the local east-north-up frame at that point on the WGS 84
 * ellipsoid, so `heading` is degrees clockwise from north, and `pitch` is
 * degrees above the horizontal (negative looks down). `height` is in meters
 * above the WGS 84 ellipsoid, not above sea level.
 */
export interface SamplePlace {
  frame: "enu";
  /** Degrees, east positive. */
  longitude: number;
  /** Degrees, north positive. */
  latitude: number;
  /** Meters above the WGS 84 ellipsoid. */
  height: number;
  /** Meters from the camera to the point. */
  range: number;
  /** Degrees clockwise from north. */
  heading: number;
  /** Degrees above the horizontal: negative looks down. */
  pitch: number;
}

/**
 * The ion samples that open at a place, by asset id.
 *
 * - 75343, New York City buildings: its root is a region of the whole city,
 *   and from the distance a fit gives, every tile is under the screen-space
 *   error (CS-1702). It opens among the towers of Midtown, a few hundred meters up.
 * - 96188, Cesium OSM Buildings: planet-scale content, whose root is the
 *   whole globe; a fit shows the globe and no building. It opens over
 *   Lower Manhattan, where the data is dense.
 * - 2275207, Google Photorealistic 3D Tiles: planet-scale too. It opens over
 *   Lower Manhattan, a few hundred meters up.
 *
 * Every other sample is a bounded tileset or model, which a fit frames where
 * it draws.
 */
export const SAMPLE_PLACES: Readonly<Record<string, SamplePlace>> = {
  // Fifth Avenue at 42nd Street, looking up the avenue (the grid runs 29°
  // east of north), from 500 m out and 190 m up, between the towers. The
  // point is at the ellipsoid, not the street: a camera set lower, 25 m
  // over the street, stood inside a block in every try (the buildings are
  // plain boxes down to the ground, and the street's height isn't known to
  // within the tens of meters a lower camera needs).
  "75343": {
    frame: "enu",
    longitude: -73.9822,
    latitude: 40.7536,
    height: 0,
    range: 500,
    heading: 29,
    pitch: -22,
  },
  "96188": {
    frame: "enu",
    longitude: -74.0134,
    latitude: 40.7061,
    height: -20,
    range: 900,
    heading: 35,
    pitch: -30,
  },
  "2275207": {
    frame: "enu",
    longitude: -74.0134,
    latitude: 40.7061,
    height: -20,
    range: 900,
    heading: 35,
    pitch: -30,
  },
};

/** The place a source opens at, if it names one. */
export function placeFor(source: Source): SamplePlace | undefined {
  return source.kind === "ion"
    ? SAMPLE_PLACES[String(source.asset)]
    : undefined;
}

/** Degrees to radians. */
const deg = Math.PI / 180;

/** A place's camera in the terms of `Viewer.zoomTo`: radians, and a sphere. */
export function placeTarget(place: SamplePlace): {
  longitude: number;
  latitude: number;
  height: number;
  /** Radius of the sphere `zoomTo` frames: its camera stands at 2.6 of it. */
  radius: number;
  heading: number;
  pitch: number;
} {
  return {
    longitude: place.longitude,
    latitude: place.latitude,
    height: place.height,
    radius: place.range / ZOOM_RANGE,
    heading: place.heading * deg,
    pitch: place.pitch * deg,
  };
}

/** `Viewer.zoomTo` stands the camera at this many radii from the framed center. */
export const ZOOM_RANGE = 2.6;

/**
 * How far past the screen-space error the root is held when the view moves
 * in: the root's error on screen is this many times the threshold, so a
 * little drift in the distance (the root's volume is not a sphere) still
 * leaves it asking for tiles.
 */
export const ROOT_MARGIN = 1.5;

export interface FramingInput {
  /** The root's bounding sphere radius, meters (what `zoomTo` fits). */
  radius: number;
  /**
   * The error the root is judged by, meters: the tileset's top-level
   * geometric error (the selection judges the root by it).
   */
  rootError: number;
  /** The screen-space error the tileset is held to, pixels. */
  maxSse: number;
  /** The view's height, CSS pixels. */
  viewportHeight: number;
  /** Tangent of half the view's vertical field of view. */
  tanY: number;
}

export interface Framing {
  /** The radius to hand `zoomTo`: its camera stands at 2.6 of it. */
  radius: number;
  /** The view moved in from the fit. */
  movedIn: boolean;
}

/**
 * The screen-space error of a tile of geometric error `error` meters seen
 * from `distance` meters: the selection's own formula.
 */
export function screenSpaceError(
  error: number,
  distance: number,
  viewportHeight: number,
  tanY: number,
): number {
  return (error * viewportHeight) / (distance * 2 * tanY);
}

/**
 * The radius to frame a tileset with, so its first frame asks for tiles.
 *
 * `zoomTo` fits a root of radius `radius` from 2.6 radii out: 1.6 radii from
 * its nearest point. When the root's error seen from there is already over
 * the threshold, that is the answer. When it is not (a city's root seen from
 * so far away that every tile is under the error, so nothing is asked for),
 * the view moves in to where the root's error is `ROOT_MARGIN` times the
 * threshold, and no nearer than its sphere's surface, since the distance is from there. Once
 * the root passes, the selection refines through its children to the tiles
 * the view needs.
 *
 * Distances are to the root's sphere; a box or a region is farther than its
 * sphere at some angles, which is what the margin is for.
 */
export function framingRadius(input: FramingInput): Framing {
  const { radius, rootError, maxSse, viewportHeight, tanY } = input;
  const fit: Framing = { radius, movedIn: false };
  if (
    !(radius > 0) ||
    !(rootError > 0) ||
    !(maxSse > 0) ||
    !(viewportHeight > 0) ||
    !(tanY > 0)
  ) {
    return fit;
  }
  const fitDistance = (ZOOM_RANGE - 1) * radius;
  if (
    screenSpaceError(rootError, fitDistance, viewportHeight, tanY) >
    maxSse * ROOT_MARGIN
  ) {
    return fit;
  }
  // The distance at which the root's error is exactly the margin's.
  const distance =
    (rootError * viewportHeight) / (2 * tanY * maxSse * ROOT_MARGIN);
  const range = radius + distance;
  return { radius: range / ZOOM_RANGE, movedIn: true };
}
