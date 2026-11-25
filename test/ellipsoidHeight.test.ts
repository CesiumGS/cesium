// Ellipsoid.cartesianToCartographic keeps height near the equator.
//
// Each point's height is its signed distance to the WGS 84 surface, found by
// Newton's method to 40 digits from the point's double coordinates (an
// outside reference, Python's decimal module, rounded here to a double).
// The points are the ones the old code got worst: near the equator, 1 km
// above or below the surface. Newton's loop used to stop on a test of the
// step before it, without applying that step, so the height was off by up
// to 3 micrometers there. Over 400 sampled points it is now off by 4
// nanometers or less, a few steps of the point's own doubles (0.93
// nanometers a step at Earth's radius). This test claims no more than 10.
import { describe, expect, it } from "vitest";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";

const cases: ReadonlyArray<{ p: [number, number, number]; height: number }> = [
  {
    p: [-5730791.696313502, -2796469.9287553835, 74972.66024329992],
    height: -1000.0000000004981,
  },
  {
    p: [5564024.086144269, -3115122.354560329, 74081.10037858575],
    height: -1000.0000000003429,
  },
  {
    p: [-1116046.4139681428, -6280395.96891522, 66527.56217328143],
    height: 999.9999999997756,
  },
  {
    p: [-5535885.948813095, -3165091.412851703, -63343.3587431885],
    height: -999.9999999997589,
  },
  {
    p: [-4857650.258762914, -4131231.154694014, 63343.3587431885],
    height: -1000.0000000004603,
  },
];

describe("Ellipsoid.cartesianToCartographic height near the equator", () => {
  // A double at Earth's radius (6.4 million m) steps by 0.93 nanometers, and
  // the point's own rounding already sits inside that. 10 nanometers is about
  // ten of those steps. The old code was off by 2 to 3 micrometers here.
  const TOLERANCE_M = 1e-8;
  const out = { longitude: 0, latitude: 0, height: 0 };

  it.each(cases)(
    "is within 10 nanometers of the exact height ($height m)",
    ({ p, height }) => {
      const c = Ellipsoid.WGS84.cartesianToCartographic(
        Float64Array.from(p),
        out,
      );
      expect(c).toBeDefined();
      expect(Math.abs(c!.height - height)).toBeLessThan(TOLERANCE_M);
    },
  );
});
