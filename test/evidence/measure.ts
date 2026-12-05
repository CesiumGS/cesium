// How the evidence suite measures a computation's error against the exact
// reference (CS-597), and how a test records what it measured for the
// evidence report.
//
// Each metric takes the inputs and one implementation's outputs, so the same
// measurement holds 2.0's TypeScript, cesium-runtime's recorded outputs and
// a deliberately broken mutant to one bound. Each returns the error in the
// claim's unit (test/registry/evidence/claims/), so "within 2" means two of
// those units.
import type { Claim } from "../registry/evidence/types.ts";
import { errorIn, fromDouble, sub, toDouble, type Real } from "./exact.ts";
import {
  cartesianToCartographic,
  cartographicToCartesian,
  eastNorthUp,
  exactEllipsoid,
  exactPoint,
  normalAtCartesian,
  normalAtCartographic,
  surfaceFoot,
  type ExactEllipsoid,
} from "./geodesy.ts";
import { hex } from "./random.ts";

/** 2⁻⁵², the gap between 1 and the next binary64. */
export const EPSILON = 2 ** -52;
const HALF_EPSILON = 2 ** -53;

/** An ellipsoid by its three radii in meters. */
export type Radii = readonly [number, number, number];

const exactCache = new Map<string, ExactEllipsoid>();
function exactOf(radii: Radii): ExactEllipsoid {
  const key = radii.join(",");
  let e = exactCache.get(key);
  if (!e) {
    e = exactEllipsoid(radii[0], radii[1], radii[2]);
    exactCache.set(key, e);
  }
  return e;
}

/** Exact inverses already computed, by radii and point (at most 20,000 kept). */
const inverses = new Map<string, ReturnType<typeof cartesianToCartographic>>();
function exactInverse(radii: Radii, p: ArrayLike<number>) {
  const key = `${radii.join(",")} ${hex(p[0]!)} ${hex(p[1]!)} ${hex(p[2]!)}`;
  let value = inverses.get(key);
  if (!value) {
    if (inverses.size >= 20_000) {
      inverses.clear();
    }
    value = cartesianToCartographic(exactOf(radii), exactPoint(p));
    inverses.set(key, value);
  }
  return value;
}

const largest = (radii: Radii) => Math.max(radii[0], radii[1], radii[2]);

/** The largest |got − exact| over components, in `unit`. */
function worstComponent(
  got: ArrayLike<number>,
  exact: readonly Real[],
  unit: number,
): number {
  let worst = 0;
  for (let i = 0; i < exact.length; i++) {
    worst = Math.max(worst, errorIn(got[i]!, exact[i]!, fromDouble(unit)));
  }
  return worst;
}

/** A geodetic point: radians and meters. */
export interface Geodetic {
  readonly longitude: number;
  readonly latitude: number;
  readonly height: number;
}

/**
 * The metrics, one per kind of claim. Each returns the error of `got` in the
 * claim's unit.
 */
export const metric = {
  /** Earth-fixed position: per coordinate, in 2⁻⁵² × (largest radius + |h|) m. */
  position(radii: Radii, input: Geodetic, got: ArrayLike<number>): number {
    const exact = cartographicToCartesian(
      exactOf(radii),
      input.longitude,
      input.latitude,
      input.height,
    );
    return worstComponent(
      got,
      exact,
      EPSILON * (largest(radii) + Math.abs(input.height)),
    );
  },

  /** A unit normal from longitude and latitude: per component, in 2⁻⁵³. */
  normalFromGeodetic(input: Geodetic, got: ArrayLike<number>): number {
    return worstComponent(
      got,
      normalAtCartographic(input.longitude, input.latitude),
      HALF_EPSILON,
    );
  },

  /** A unit normal through an Earth-fixed point: per component, in 2⁻⁵³. */
  normalFromPoint(
    radii: Radii,
    p: ArrayLike<number>,
    got: ArrayLike<number>,
  ): number {
    return worstComponent(
      got,
      normalAtCartesian(exactOf(radii), exactPoint(p)),
      HALF_EPSILON,
    );
  },

  /**
   * Latitude from an Earth-fixed point, in 2⁻⁵³ ÷ max(cos φ, 2⁻²⁷) radians:
   * arcsine's condition grows as 1/cos φ toward a pole, until n_z rounds to
   * 1 within about 2⁻²⁷ radians of it.
   */
  latitude(radii: Radii, p: ArrayLike<number>, got: number): number {
    const exact = exactInverse(radii, p);
    const cosLat = Math.cos(toDouble(exact.latitude));
    return errorIn(
      got,
      exact.latitude,
      fromDouble(HALF_EPSILON / Math.max(cosLat, 2 ** -27)),
    );
  },

  /**
   * Longitude from an Earth-fixed point, as the ground arc it moves: |Δλ| ×
   * cos φ, in 2⁻⁵³ radians. Δλ is taken across the antimeridian's cut.
   */
  longitude(radii: Radii, p: ArrayLike<number>, got: number): number {
    const exact = exactInverse(radii, p);
    let d = Math.abs(toDouble(sub(fromDouble(got), exact.longitude)));
    if (d > Math.PI) {
      d = Math.abs(d - 2 * Math.PI);
    }
    return (d * Math.cos(toDouble(exact.latitude))) / HALF_EPSILON;
  },

  /** Height from an Earth-fixed point, in 2⁻⁵² × (largest radius + |h|) m. */
  height(radii: Radii, p: ArrayLike<number>, got: number): number {
    const exact = exactInverse(radii, p);
    const h = Math.abs(toDouble(exact.height));
    return errorIn(
      got,
      exact.height,
      fromDouble(EPSILON * (largest(radii) + h)),
    );
  },

  /** The foot of the normal on the surface: per coordinate, in nanometers. */
  foot(radii: Radii, p: ArrayLike<number>, got: ArrayLike<number>): number {
    const { foot } = surfaceFoot(exactOf(radii), exactPoint(p));
    return worstComponent(got, foot, 1e-9);
  },

  /**
   * The east-north-up matrix's rotation (column-major, columns east, north,
   * up): per entry, in 2⁻⁵³. Off the polar axis only.
   */
  eastNorthUp(
    radii: Radii,
    p: ArrayLike<number>,
    got: ArrayLike<number>,
  ): number {
    const { east, north, up } = eastNorthUp(exactOf(radii), exactPoint(p));
    return Math.max(
      worstComponent([got[0]!, got[1]!, got[2]!], east, HALF_EPSILON),
      worstComponent([got[4]!, got[5]!, got[6]!], north, HALF_EPSILON),
      worstComponent([got[8]!, got[9]!, got[10]!], up, HALF_EPSILON),
    );
  },
};

/** The largest error over a set of cases, and the case that gave it. */
export interface Measurement {
  readonly cases: number;
  readonly max: number;
  /** The worst case, its inputs in words and hex. */
  readonly worst: string;
}

/** The largest of `error` over `cases`; `undefined` skips a case. */
export function maxOver<T>(
  cases: readonly T[],
  describeCase: (c: T) => string,
  error: (c: T) => number | undefined,
): Measurement {
  let max = -Infinity;
  let worst = "no cases";
  let counted = 0;
  for (const c of cases) {
    const e = error(c);
    if (e === undefined) {
      continue;
    }
    counted++;
    if (!(e <= max)) {
      max = e;
      worst = describeCase(c);
    }
  }
  return { cases: counted, max: counted === 0 ? NaN : max, worst };
}

/** A point in words and hex. */
export const describePoint = (p: ArrayLike<number>): string =>
  `(${p[0]}, ${p[1]}, ${p[2]}) m [${hex(p[0]!)} ${hex(p[1]!)} ${hex(p[2]!)}]`;

/** What a test records for the report: the claim, the measurement, the bound. */
export interface Evidence {
  readonly claim: string;
  readonly bound: number;
  readonly unit: string;
  /** The sample measured (a sampled claim's check sample), when it has a name. */
  readonly sample?: string;
  readonly cases: number;
  readonly measured: number;
  readonly worst: string;
}

/**
 * A sampled bound is at least this many times the largest error on its
 * fit sample (test/evidence/README.md, "Adding a claim").
 */
export const FIT_MARGIN = 1.5;

/** What a test records when it fits a sampled claim's bound on its fit sample. */
export interface FitRecord {
  readonly claim: string;
  readonly sample: string;
  readonly bound: number;
  readonly cases: number;
  readonly measured: number;
  readonly worst: string;
}

/** What a mutant's test records for the report: the claim it breaks, and by how much. */
export interface MutantRecord {
  readonly claim: string;
  readonly mutant: string;
  readonly measured: number;
  readonly bound: number;
}

/**
 * Records `m` on the running test for the evidence report
 * (scripts/evidenceReport.mjs reads it from Vitest's JSON output), and
 * returns it for the test's own assertion.
 */
export function recordEvidence(
  task: { meta: object },
  claim: Claim,
  m: Measurement,
  sample?: string,
): Evidence {
  const evidence: Evidence = {
    claim: claim.id,
    bound: claim.bound,
    unit: claim.unit,
    ...(sample === undefined ? {} : { sample }),
    cases: m.cases,
    measured: m.max,
    worst: m.worst,
  };
  (task.meta as { evidence?: Evidence }).evidence = evidence;
  return evidence;
}

/**
 * Records a sampled claim's fit for the evidence report: the largest error
 * on the fit sample, which the claim's bound must be at least FIT_MARGIN
 * times.
 */
export function recordFit(
  task: { meta: object },
  claim: Claim,
  m: Measurement,
  sample: string,
): FitRecord {
  const fit: FitRecord = {
    claim: claim.id,
    sample,
    bound: claim.bound,
    cases: m.cases,
    measured: m.max,
    worst: m.worst,
  };
  (task.meta as { fit?: FitRecord }).fit = fit;
  return fit;
}
