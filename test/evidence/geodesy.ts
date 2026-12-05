// The exact mathematics of 2.0's ellipsoid functions (packages/core/src/
// math/ellipsoid.ts and transforms.ts), in test/evidence/exact.ts's
// high-precision reals (CS-597).
//
// Each function here is the formula's real-number value at the same binary64
// inputs: the radii and the point exactly as given, with no rounding between
// steps. So the difference between 2.0's result and this one is the
// floating-point error of 2.0's computation, and only that. It says nothing
// about how well an ellipsoid models the Earth or the Moon: that is the
// datum's accuracy, a different question with different evidence.
import {
  ONE,
  type Real,
  type Real3,
  add,
  asin,
  atan2,
  cross3,
  div,
  dot3,
  fromDouble,
  mul,
  normalize3,
  sign,
  sinCos,
  sqrt,
  sub,
  toDouble,
} from "./exact.ts";

/** An ellipsoid's radii, exactly as the binary64 values given. */
export interface ExactEllipsoid {
  readonly radii: Real3;
  readonly radiiSquared: Real3;
}

export function exactEllipsoid(
  x: number,
  y: number,
  z: number,
): ExactEllipsoid {
  const radii: Real3 = [fromDouble(x), fromDouble(y), fromDouble(z)];
  return {
    radii,
    radiiSquared: [
      mul(radii[0], radii[0]),
      mul(radii[1], radii[1]),
      mul(radii[2], radii[2]),
    ],
  };
}

/** The unit normal at a geodetic longitude and latitude (radians). */
export function normalAtCartographic(
  longitude: number,
  latitude: number,
): Real3 {
  const [sinLon, cosLon] = sinCos(fromDouble(longitude));
  const [sinLat, cosLat] = sinCos(fromDouble(latitude));
  return [mul(cosLat, cosLon), mul(cosLat, sinLon), sinLat];
}

/** Earth-fixed position of a geodetic point: N·k/γ + h·n. */
export function cartographicToCartesian(
  e: ExactEllipsoid,
  longitude: number,
  latitude: number,
  height: number,
): Real3 {
  const n = normalAtCartographic(longitude, latitude);
  const k: Real3 = [
    mul(e.radiiSquared[0], n[0]),
    mul(e.radiiSquared[1], n[1]),
    mul(e.radiiSquared[2], n[2]),
  ];
  const gamma = sqrt(dot3(n, k));
  const h = fromDouble(height);
  return [0, 1, 2].map((i) =>
    add(div(k[i]!, gamma), mul(h, n[i]!)),
  ) as unknown as Real3;
}

/** The unit normal through an Earth-fixed point: normalize(p ⊙ 1/r²). */
export function normalAtCartesian(e: ExactEllipsoid, p: Real3): Real3 {
  return normalize3([
    div(p[0], e.radiiSquared[0]),
    div(p[1], e.radiiSquared[1]),
    div(p[2], e.radiiSquared[2]),
  ]);
}

/** Newton's steps on the foot's λ: a few from a binary64 start; 200 at most. */
const MAX_STEPS = 200;
/** Stop when a step is below 2⁻²³⁰ m², which moves the foot by under 2⁻²⁵⁰ m. */
const SETTLED = 1n << 90n;

/**
 * The foot of the normal through `p` on the ellipsoid: s = p ⊙ r²/(r² + λ),
 * with λ the root of Σ pᵢ² rᵢ² / (rᵢ² + λ)² = 1, found by Newton's method.
 * λ's sign is the side of the surface `p` is on. Throws if it doesn't settle.
 */
export function surfaceFoot(
  e: ExactEllipsoid,
  p: Real3,
): { foot: Real3; lambda: Real } {
  const r2 = e.radiiSquared;
  const p2r2 = [0, 1, 2].map((i) => mul(mul(p[i]!, p[i]!), r2[i]!));
  // Start from a binary64 estimate: λ ≈ (|p| − ρ)·ρ, with ρ the ellipsoid's
  // radius toward p.
  const pd = p.map(toDouble);
  const rd = e.radii.map(toDouble);
  const length = Math.hypot(pd[0]!, pd[1]!, pd[2]!);
  const rho =
    1 /
    Math.sqrt(
      (pd[0]! / rd[0]!) ** 2 / length ** 2 +
        (pd[1]! / rd[1]!) ** 2 / length ** 2 +
        (pd[2]! / rd[2]!) ** 2 / length ** 2,
    );
  const floor = -[r2[0], r2[1], r2[2]].reduce((a, b) => (a < b ? a : b));
  let lambda = fromDouble((length - rho) * rho);
  if (lambda <= floor) {
    lambda = floor / 2n;
  }
  for (let step = 0; step < MAX_STEPS; step++) {
    let f = -ONE;
    let df = 0n;
    for (let i = 0; i < 3; i++) {
      const d = add(r2[i]!, lambda);
      const d2 = mul(d, d);
      f += div(p2r2[i]!, d2);
      df -= 2n * div(p2r2[i]!, mul(d2, d));
    }
    let delta = div(f, df);
    // The root wanted is the one above −(smallest r²), where f falls
    // monotonically (the nearest foot). A step past that pole is halved
    // back toward it, so Newton's method can't land on another root.
    if (lambda - delta <= floor) {
      delta = (lambda - floor) / 2n;
    }
    lambda = sub(lambda, delta);
    if ((delta < 0n ? -delta : delta) < SETTLED) {
      return { foot: footAt(p, r2, lambda), lambda };
    }
  }
  throw new Error("surfaceFoot: Newton's method didn't settle");
}

/** p ⊙ r²/(r² + λ). */
function footAt(p: Real3, r2: Real3, lambda: Real): Real3 {
  return [
    div(mul(p[0], r2[0]), add(r2[0], lambda)),
    div(mul(p[1], r2[1]), add(r2[1], lambda)),
    div(mul(p[2], r2[2]), add(r2[2], lambda)),
  ];
}

/** Geodetic longitude, latitude (radians) and height (meters) of `p`. */
export function cartesianToCartographic(
  e: ExactEllipsoid,
  p: Real3,
): { longitude: Real; latitude: Real; height: Real } {
  const { foot, lambda } = surfaceFoot(e, p);
  const n = normalAtCartesian(e, foot);
  const d: Real3 = [sub(p[0], foot[0]), sub(p[1], foot[1]), sub(p[2], foot[2])];
  return {
    longitude: atan2(n[1], n[0]),
    latitude: asin(n[2]),
    height: BigInt(sign(lambda)) * sqrt(dot3(d, d)),
  };
}

/**
 * The east-north-up basis at `p` (off the polar axis): up the normal
 * through p, east normalize(−y, x, 0), north up × east.
 */
export function eastNorthUp(
  e: ExactEllipsoid,
  p: Real3,
): { east: Real3; north: Real3; up: Real3 } {
  const up = normalAtCartesian(e, p);
  const east = normalize3([-p[1], p[0], 0n]);
  return { east, north: cross3(up, east), up };
}

/** A binary64 point as exact reals. */
export const exactPoint = (p: ArrayLike<number>): Real3 => [
  fromDouble(p[0]!),
  fromDouble(p[1]!),
  fromDouble(p[2]!),
];
