// What a view's glare takes its light from (docs/design/sky-light-and-points-unifications.md, point 3). A
// first version: the sun, where the view draws it, and the star field's bright end. 5e
// adds the Moon and the planets.
import { SOLAR_ILLUMINANCE } from "./Body.ts";

/** What a view has in its list of light sources. */
export interface LightList {
  sun: boolean;
  stars: number;
  /**
   * The sun's light for its record, lux: the view's own
   * (`ViewLighting.sunIlluminance`), or on a body with no air the light
   * outside air (`SOLAR_ILLUMINANCE`, until 5e); −1 reads it from the
   * sun-light table, through the body's air.
   */
  sunIlluminance: number;
}

/**
 * The list for `view`: the sun where it draws it (`sunDisk`, with an atmosphere), and
 * the `brightStars` the sky holds, where it draws its sky.
 */
export function lightListFor(
  view: {
    readonly background: "atmosphere" | "color";
    readonly sunDisk: boolean;
    readonly body: { readonly atmosphere?: unknown };
    readonly lighting?: { readonly sunIlluminance: number | "atmosphere" };
  },
  brightStars: number,
  out: LightList = { sun: false, stars: 0, sunIlluminance: -1 },
): LightList {
  const air = !!view.body.atmosphere;
  const sky = view.background === "atmosphere" && air;
  out.sun = sky && view.sunDisk;
  out.stars = sky ? brightStars : 0;
  const set = view.lighting?.sunIlluminance;
  out.sunIlluminance =
    typeof set === "number" ? set : air ? -1 : SOLAR_ILLUMINANCE;
  return out;
}
