import { MARS, type Body } from "@cesium/core";

/**
 * The refusal of `bodyFixed` for a body the frame tree has no fixed frame
 * for: it names what the tree holds and, for Mars (a known body), what is
 * missing. One text, for the catalog and for `createFrames`.
 */
export function noFixedFrame(body: Body): Error {
  const missing =
    body.naifId === MARS.naifId
      ? ", and has no Mars rotation model or ephemeris yet"
      : "";
  return new Error(
    `frames: "${body.name}" has no fixed frame in the built-in tree (NAIF id ${body.naifId ?? "unset"}): it holds the Earth's ITRF (399) and the Moon's MOON_ME (301)${missing}`,
  );
}
