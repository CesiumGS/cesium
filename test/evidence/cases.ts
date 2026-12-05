// The inputs the evidence suite's geodetic claims are measured at (CS-597):
// seeded samples on three bodies for 2.0's TypeScript, in two disjoint
// samples. A sampled claim's bound is fitted on FIT and checked on CHECK, so
// the check isn't the same data the bound was set from. The runtime's
// inputs are its vector record, in test/evidence/record.ts.
import { Ellipsoid } from "../../packages/core/src/math/ellipsoid.ts";
import type { Radii } from "./measure.ts";
import {
  generator,
  geodeticSamples,
  nearPole,
  type GeodeticInput,
} from "./random.ts";

/** A body the claims are measured on, and the heights they cover. */
export interface Body {
  readonly name: string;
  readonly ellipsoid: Ellipsoid;
  readonly radii: Radii;
  /** Heights in meters, from the deepest to the highest sampled. */
  readonly heights: readonly [number, number];
}

const body = (
  name: string,
  ellipsoid: Ellipsoid,
  heights: readonly [number, number],
): Body => ({
  name,
  ellipsoid,
  radii: [ellipsoid.radii[0]!, ellipsoid.radii[1]!, ellipsoid.radii[2]!],
  heights,
});

/**
 * WGS 84 from the deepest ocean trench to past geostationary orbit, the
 * Moon's sphere to 10,000 km, and the runtime record's triaxial test body
 * (not a real one), so the third radius differs from the second.
 */
export const BODIES: readonly Body[] = [
  body("WGS 84", Ellipsoid.WGS84, [-11_000, 40_000_000]),
  body("the Moon's sphere", Ellipsoid.MOON, [-10_000, 10_000_000]),
  body(
    "a triaxial test body",
    new Ellipsoid(6378137, 6370000, 6356752.314245179),
    [-11_000, 40_000_000],
  ),
];

/** Seeded cases per body. */
export const SAMPLES_PER_BODY = 330;

/**
 * One of the two samples. Body `i` draws its geodetic cases from seed
 * `seed + i` and its Earth-fixed points from `seed + 1000 + i`, so FIT's
 * seeds (597 to 599 and 1,597 to 1,599) and CHECK's (5,970 to 5,972 and
 * 6,970 to 6,972) don't meet. The fixed edge cases (the poles, the
 * equator, the antimeridian) are CHECK's only, so the bounds are checked
 * at inputs the fit never saw.
 */
export interface Sample {
  /** How a claim names the sample: `seed 597`. */
  readonly name: string;
  readonly seed: number;
  /** Whether the fixed edge cases come first. */
  readonly fixed: boolean;
}

/** The sample the sampled bounds were fitted on. */
export const FIT: Sample = { name: "seed 597", seed: 597, fixed: false };

/** The sample the tests check the bounds on, disjoint from FIT. */
export const CHECK: Sample = { name: "seed 5970", seed: 5970, fixed: true };

/** A geodetic input on a body. */
export interface BodyCase {
  readonly body: Body;
  readonly input: GeodeticInput;
}

/** Every body's cases in `sample`. */
export function bodyCases(
  sample: Sample = CHECK,
  count = SAMPLES_PER_BODY,
): BodyCase[] {
  return BODIES.flatMap((b, i) =>
    geodeticSamples({
      count,
      seed: sample.seed + i,
      heights: b.heights,
      nearSurface: 10_000,
      fixed: sample.fixed,
    }).map((input) => ({ body: b, input })),
  );
}

/** An Earth-fixed point on a body, in meters. */
export interface PointCase {
  readonly body: Body;
  readonly p: Float64Array;
}

/**
 * Σ (pᵢ/rᵢ)²: 1 on the surface. Below 0.1 (within about 2,000 km of
 * Earth's center), 2.0 and the runtime scale the point toward the center
 * instead of along the normal (1.x's `scaleToGeodeticSurface`), so their
 * inverse isn't geodetic there and no inverse claim covers it.
 */
export const scaledNorm = (radii: Radii, p: ArrayLike<number>): number =>
  (p[0]! / radii[0]) ** 2 + (p[1]! / radii[1]) ** 2 + (p[2]! / radii[2]) ** 2;

/** Where the inverse claims hold: outside the center's scaled region. */
export const inInverseDomain = (radii: Radii, p: ArrayLike<number>): boolean =>
  scaledNorm(radii, p) >= 0.1;

/**
 * Earth-fixed points for the inverse claims: each body's forward points
 * (from its geodetic cases), and as many drawn directly, uniform in
 * direction (a quarter of them log-uniform in colatitude near a pole),
 * half within 10 km of the surface and half between a third of the radius
 * and the body's highest height.
 */
export function pointCases(
  sample: Sample = CHECK,
  count = SAMPLES_PER_BODY,
): PointCase[] {
  const forward = bodyCases(sample, count).map(({ body, input }) => ({
    body,
    p: body.ellipsoid.cartographicToCartesian(
      {
        longitude: input.longitude,
        latitude: input.latitude,
        height: input.height,
      },
      new Float64Array(3),
    ),
  }));
  const drawn = BODIES.flatMap((b, bodyIndex) => {
    const next = generator(sample.seed + 1000 + bodyIndex);
    const out: PointCase[] = [];
    for (let i = 0; i < count; i++) {
      // A quarter near a pole, log-uniform in colatitude; the rest uniform
      // in direction.
      const colatitude = i % 4 === 3 ? nearPole(next()) : undefined;
      const z =
        colatitude === undefined
          ? next() * 2 - 1
          : (next() < 0.5 ? -1 : 1) * Math.cos(colatitude);
      const angle = next() * 2 * Math.PI;
      const ring =
        colatitude === undefined ? Math.sqrt(1 - z * z) : Math.sin(colatitude);
      const d = [ring * Math.cos(angle), ring * Math.sin(angle), z];
      // The surface's distance in this direction, then a shell around it.
      const surface =
        1 /
        Math.sqrt(
          (d[0]! / b.radii[0]) ** 2 +
            (d[1]! / b.radii[1]) ** 2 +
            (d[2]! / b.radii[2]) ** 2,
        );
      const distance =
        i % 2 === 0
          ? surface + (next() * 2 - 1) * 10_000
          : surface / 3 + next() * (surface + b.heights[1] - surface / 3);
      out.push({
        body: b,
        p: Float64Array.from(d, (x) => x * distance),
      });
    }
    return out;
  });
  return [...forward, ...drawn].filter((c) =>
    inInverseDomain(c.body.radii, c.p),
  );
}

/** Offsets (x, y) in meters, each within isOnPolarAxis's 10⁻¹⁴ m (transforms.ts). */
const AXIS_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [-0, 0],
  [0, -0],
  [1e-14, -1e-14],
  [-5e-15, 3e-15],
];

/**
 * Fixed Earth-fixed points on each body's polar axis, where
 * eastNorthUpToFixedFrame takes its special case: at both poles, 1 km
 * below and above them, at the body's highest height, and a third and a
 * tenth of the way out from the center, each at five offsets from the
 * axis of at most 10⁻¹⁴ m: 180 in all.
 */
export function polarAxisPoints(): PointCase[] {
  return BODIES.flatMap((b) => {
    const r = b.radii[2];
    return [r, r - 1000, r + 1000, r + b.heights[1], r / 3, r / 10].flatMap(
      (distance) =>
        [-1, 1].flatMap((side) =>
          AXIS_OFFSETS.map(([x, y]) => ({
            body: b,
            p: Float64Array.of(x, y, side * distance),
          })),
        ),
    );
  });
}
