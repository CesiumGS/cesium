// Seeded inputs and a small property harness for the evidence suite
// (CS-597). No dependency: a fixed-seed generator, so every run draws the
// same inputs and a failure names the seed and the case that reproduce it.

/** A generator of numbers in [0, 1): mulberry32, from a 32-bit seed. */
export function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const view = new DataView(new ArrayBuffer(8));

/** A binary64 value's bits in hex, so a reported input reproduces exactly. */
export function hex(x: number): string {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** The binary64 value `steps` places above `x` (below for negative steps). */
export function nudge(x: number, steps: number): number {
  view.setFloat64(0, x);
  const bits = view.getBigInt64(0);
  view.setBigInt64(0, x >= 0 ? bits + BigInt(steps) : bits - BigInt(steps));
  return view.getFloat64(0);
}

/** A geodetic input: longitude and latitude in radians, height in meters. */
export interface GeodeticInput {
  readonly longitude: number;
  readonly latitude: number;
  readonly height: number;
}

/** Where the samples are drawn from, and how many. */
export interface GeodeticDomain {
  readonly count: number;
  readonly seed: number;
  /** Heights in meters, drawn uniformly between these. */
  readonly heights: readonly [number, number];
  /** Also heights near the surface, within this many meters. */
  readonly nearSurface: number;
  /** Whether the fixed edge cases come first (true when left out). */
  readonly fixed?: boolean;
}

/**
 * The fixed cases first, unless `fixed` is false (the poles, the equator, the antimeridian, a
 * latitude a few steps from each pole, the corners the old code got worst),
 * then `count` seeded ones: a quarter uniform in latitude, a quarter within
 * a degree of a pole, a quarter within a degree of the equator, and a
 * quarter log-uniform in colatitude near a pole (`nearPole`); heights from
 * the domain's range or near the surface.
 */
export function geodeticSamples(domain: GeodeticDomain): GeodeticInput[] {
  const halfPi = Math.PI / 2;
  const out: GeodeticInput[] = [];
  for (const height of domain.fixed === false
    ? []
    : [0, -1000, 1000, domain.heights[1]]) {
    for (const [longitude, latitude] of [
      [0, 0],
      [Math.PI, 0],
      [-Math.PI, 0],
      [halfPi, 0],
      [0.3, halfPi],
      [0.3, -halfPi],
      [1.1, nudge(halfPi, -1)],
      [-2.5, nudge(-halfPi, 1)],
      [2.0, nudge(halfPi, -1000)],
      [nudge(Math.PI, -1), 1e-9],
    ] as const) {
      out.push({ longitude, latitude, height });
    }
  }
  const next = generator(domain.seed);
  const [low, high] = domain.heights;
  for (let i = 0; i < domain.count; i++) {
    const longitude = (next() * 2 - 1) * Math.PI;
    const band = i % 4;
    const side = next() < 0.5 ? -1 : 1;
    const latitude =
      band === 0
        ? (next() * 2 - 1) * halfPi
        : band === 1
          ? side * (halfPi - next() * (Math.PI / 180))
          : band === 2
            ? (next() * 2 - 1) * (Math.PI / 180)
            : side * (halfPi - nearPole(next()));
    const height =
      next() < 0.5
        ? low + next() * (high - low)
        : (next() * 2 - 1) * domain.nearSurface;
    out.push({ longitude, latitude, height });
  }
  return out;
}

/**
 * A colatitude in radians, log-uniform from 2⁻³⁰ to 2⁻⁵ (6 millimeters to
 * 200 kilometers from a pole on Earth), so the band where the latitude's
 * arcsine weakens, and where it rounds to ±90°, is sampled evenly.
 */
export const nearPole = (u: number): number => 2 ** (-30 + 25 * u);

/** A property's failures: each case that broke it, with why. */
export interface PropertyResult {
  readonly cases: number;
  readonly failures: readonly string[];
}

/**
 * Checks `property` on every case, keeping each failure's message with the
 * case's index and inputs in hex. `property` returns `undefined` when the
 * case holds.
 */
export function forAll<T>(
  cases: readonly T[],
  describeCase: (c: T) => string,
  property: (c: T) => string | undefined,
): PropertyResult {
  const failures: string[] = [];
  cases.forEach((c, i) => {
    const why = property(c);
    if (why !== undefined) {
      failures.push(`case ${i} (${describeCase(c)}): ${why}`);
    }
  });
  return { cases: cases.length, failures };
}

/** A geodetic input in words and hex. */
export const describeGeodetic = (c: GeodeticInput): string =>
  `longitude ${c.longitude} [${hex(c.longitude)}], latitude ${c.latitude} [${hex(c.latitude)}], height ${c.height} m [${hex(c.height)}]`;
