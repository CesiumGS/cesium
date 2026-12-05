// How each geodetic claim is measured (CS-597), for any implementation: the
// tests run them on 2.0's TypeScript and on cesium-runtime's record, and
// test/evidence/mutants.test.ts runs the same checks on broken versions to
// show each one catches a mistake.
import {
  cartographic,
  type Ellipsoid,
} from "../../packages/core/src/math/ellipsoid.ts";
import {
  eastNorthUpToFixedFrame,
  isOnPolarAxis,
} from "../../packages/core/src/math/transforms.ts";
import {
  inInverseDomain,
  polarAxisPoints,
  type BodyCase,
  type PointCase,
} from "./cases.ts";
import {
  cross3,
  dot3,
  fromDouble,
  ONE,
  toDouble,
  type Real3,
} from "./exact.ts";
import {
  describePoint,
  EPSILON,
  maxOver,
  metric,
  type Geodetic,
  type Measurement,
  type Radii,
} from "./measure.ts";
import { describeGeodetic } from "./random.ts";
import type { RecordVector } from "./record.ts";

/** The functions a geodetic claim is about, in one implementation. */
export interface GeodeticImplementation {
  toCartesian(e: Ellipsoid, g: Geodetic): ArrayLike<number>;
  normalFromGeodetic(e: Ellipsoid, g: Geodetic): ArrayLike<number>;
  normalFromPoint(e: Ellipsoid, p: Float64Array): ArrayLike<number>;
  toGeodetic(e: Ellipsoid, p: Float64Array): Geodetic;
  foot(e: Ellipsoid, p: Float64Array): ArrayLike<number>;
  eastNorthUp(e: Ellipsoid, p: Float64Array): ArrayLike<number>;
}

/** 2.0's TypeScript (packages/core/src/math). */
export const CORE: GeodeticImplementation = {
  toCartesian: (e, g) =>
    e.cartographicToCartesian(
      cartographic(g.longitude, g.latitude, g.height),
      new Float64Array(3),
    ),
  normalFromGeodetic: (e, g) =>
    e.geodeticSurfaceNormalCartographic(
      cartographic(g.longitude, g.latitude),
      new Float64Array(3),
    ),
  normalFromPoint: (e, p) => e.geodeticSurfaceNormal(p, new Float64Array(3))!,
  toGeodetic: (e, p) => e.cartesianToCartographic(p, cartographic())!,
  foot: (e, p) => e.scaleToGeodeticSurface(p, new Float64Array(3))!,
  eastNorthUp: (e, p) => eastNorthUpToFixedFrame(p, e, new Float64Array(16)),
};

const onBody = (c: BodyCase) => `${c.body.name}, ${describeGeodetic(c.input)}`;
const atPoint = (c: PointCase) => `${c.body.name}, ${describePoint(c.p)}`;

/** The exact claims on 2.0's functions: core.toCartesian.position and the rest. */
export function exactChecks(
  impl: GeodeticImplementation,
  geodetic: readonly BodyCase[],
  points: readonly PointCase[],
): Record<string, () => Measurement> {
  const e = (c: BodyCase | PointCase) => c.body.ellipsoid;
  return {
    "core.toCartesian.position": () =>
      maxOver(geodetic, onBody, (c) =>
        metric.position(c.body.radii, c.input, impl.toCartesian(e(c), c.input)),
      ),
    "core.normal.fromGeodetic": () =>
      maxOver(geodetic, onBody, (c) =>
        metric.normalFromGeodetic(
          c.input,
          impl.normalFromGeodetic(e(c), c.input),
        ),
      ),
    "core.normal.fromPoint": () =>
      maxOver(points, atPoint, (c) =>
        metric.normalFromPoint(
          c.body.radii,
          c.p,
          impl.normalFromPoint(e(c), c.p),
        ),
      ),
    "core.toGeodetic.latitude": () =>
      maxOver(points, atPoint, (c) =>
        metric.latitude(c.body.radii, c.p, impl.toGeodetic(e(c), c.p).latitude),
      ),
    "core.toGeodetic.longitude": () =>
      maxOver(points, atPoint, (c) =>
        metric.longitude(
          c.body.radii,
          c.p,
          impl.toGeodetic(e(c), c.p).longitude,
        ),
      ),
    "core.toGeodetic.height": () =>
      maxOver(points, atPoint, (c) =>
        metric.height(c.body.radii, c.p, impl.toGeodetic(e(c), c.p).height),
      ),
    "core.foot": () =>
      maxOver(points, atPoint, (c) =>
        metric.foot(c.body.radii, c.p, impl.foot(e(c), c.p)),
      ),
    "core.eastNorthUp.rotation": () =>
      maxOver(points, atPoint, (c) =>
        isOnPolarAxis(c.p[0]!, c.p[1]!)
          ? undefined
          : metric.eastNorthUp(c.body.radii, c.p, impl.eastNorthUp(e(c), c.p)),
      ),
  };
}

/** An inverse flattening as a ratio of integers, N/D, so it is exact. */
export interface InverseFlattening {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

/**
 * WGS 84's defining parameters, as its standard (NIMA TR8350.2) states them,
 * written here rather than read from Ellipsoid.WGS84: the semi-major axis
 * a = 6,378,137 m and the inverse flattening 1/f = 298.257223563.
 */
export const WGS84_A = 6378137;
export const WGS84_INVERSE_FLATTENING: InverseFlattening = {
  numerator: 298_257_223_563n,
  denominator: 1_000_000_000n,
};

/** b = a(1 − f) in meters, computed exactly and rounded once to binary64. */
export function polarRadius(a: number, inverse: InverseFlattening): number {
  // a(1 − 1/(N/D)) = a(N − D)/N.
  return toDouble(
    (fromDouble(a) * (inverse.numerator - inverse.denominator)) /
      inverse.numerator,
  );
}

/**
 * core.wgs84.radii: how many of `radii` differ from WGS 84's (a, a, b),
 * each the binary64 nearest its exact value.
 */
export function wgs84RadiiCheck(radii: Radii): Measurement {
  const want = [
    WGS84_A,
    WGS84_A,
    polarRadius(WGS84_A, WGS84_INVERSE_FLATTENING),
  ];
  const wrong = [0, 1, 2].filter((i) => radii[i] !== want[i]);
  return {
    cases: 3,
    max: wrong.length,
    worst:
      wrong.length === 0
        ? `radii (${radii.join(", ")}) m, as WGS 84 defines them`
        : wrong
            .map((i) => `radius ${i + 1} is ${radii[i]} m, not ${want[i]} m`)
            .join("; "),
  };
}

/** The record's answered vectors for `name`; Earth-fixed inputs only in the inverse domain. */
export function answered(
  vectors: readonly RecordVector[],
  name: string,
  earthFixed: boolean,
): (RecordVector & { outputs: readonly number[] })[] {
  return vectors.filter(
    (v): v is RecordVector & { outputs: readonly number[] } =>
      v.name === name &&
      typeof v.outputs !== "string" &&
      (!earthFixed || inInverseDomain(v.radii, v.input)),
  );
}

// The record's own line, so a worst case can be looked up in the file.
const where = (v: RecordVector) =>
  `the runtime's geodetic record, line ${v.line}, radii (${v.radii.join(", ")}) m, input ${describePoint(v.input)}`;

const geodeticOf = (v: RecordVector): Geodetic => ({
  longitude: v.input[0],
  latitude: v.input[1],
  height: v.input[2],
});

/**
 * The claims on the runtime's recorded outputs. `outputs` maps a vector's
 * recorded outputs (the identity for the record as written; a mutant
 * changes them).
 */
export function recordChecks(
  vectors: readonly RecordVector[],
  outputs: (
    v: RecordVector & { outputs: readonly number[] },
  ) => readonly number[] = (v) => v.outputs,
): Record<string, () => Measurement> {
  const onAxis = (v: RecordVector) =>
    Math.abs(v.input[0]) <= 1e-14 && Math.abs(v.input[1]) <= 1e-14;
  return {
    "runtime.toCartesian.position": () =>
      maxOver(
        answered(vectors, "cartographic_to_cartesian", false),
        where,
        (v) => metric.position(v.radii, geodeticOf(v), outputs(v)),
      ),
    "runtime.normal.fromGeodetic": () =>
      maxOver(
        answered(vectors, "geodetic_surface_normal_cartographic", false),
        where,
        (v) => metric.normalFromGeodetic(geodeticOf(v), outputs(v)),
      ),
    "runtime.normal.fromPoint": () =>
      maxOver(answered(vectors, "geodetic_surface_normal", true), where, (v) =>
        metric.normalFromPoint(v.radii, v.input, outputs(v)),
      ),
    "runtime.toGeodetic.latitude": () =>
      maxOver(
        answered(vectors, "cartesian_to_cartographic", true),
        where,
        (v) => metric.latitude(v.radii, v.input, outputs(v)[1]!),
      ),
    "runtime.toGeodetic.longitude": () =>
      maxOver(
        answered(vectors, "cartesian_to_cartographic", true),
        where,
        (v) => metric.longitude(v.radii, v.input, outputs(v)[0]!),
      ),
    "runtime.toGeodetic.height": () =>
      maxOver(
        answered(vectors, "cartesian_to_cartographic", true),
        where,
        (v) => metric.height(v.radii, v.input, outputs(v)[2]!),
      ),
    "runtime.foot": () =>
      maxOver(
        answered(vectors, "scale_to_geodetic_surface", true),
        where,
        (v) => metric.foot(v.radii, v.input, outputs(v)),
      ),
    "runtime.eastNorthUp.rotation": () =>
      maxOver(answered(vectors, "east_north_up_to_fixed", true), where, (v) =>
        onAxis(v)
          ? undefined
          : metric.eastNorthUp(v.radii, v.input, outputs(v)),
      ),
  };
}

const COS_80 = Math.cos((80 * Math.PI) / 180);

/**
 * The property claims: round trips, mirror symmetries and the frame's
 * rigidity, off the polar axis and on it. An exact property measures the
 * number of coordinates or parts that break it at the worst case, so 0
 * holds.
 */
export function propertyChecks(
  impl: GeodeticImplementation,
  geodetic: readonly BodyCase[],
  points: readonly PointCase[],
): Record<string, () => Measurement> {
  const nearEquator = geodetic.filter(
    (c) => Math.cos(c.input.latitude) >= COS_80,
  );
  const pointsNearEquator = points.filter(
    (c) => Math.hypot(c.p[0]!, c.p[1]!) / Math.hypot(...c.p) >= COS_80,
  );
  const mirrored = (
    c: BodyCase,
    longitude: number,
    latitude: number,
    sign: readonly number[],
  ) => {
    const p = impl.toCartesian(c.body.ellipsoid, c.input);
    const q = impl.toCartesian(c.body.ellipsoid, {
      longitude,
      latitude,
      height: c.input.height,
    });
    // Equal as numbers, not bit for bit: a zero's sign may differ. On the
    // equator below the surface, z is 0 + (−0) = 0 both ways, where the
    // mirror's sign would make one of them −0.
    return [0, 1, 2].filter((i) => q[i] !== sign[i]! * p[i]!).length;
  };
  return {
    "core.roundTrip.geodetic": () =>
      maxOver(nearEquator, onBody, (c) => {
        const e = c.body.ellipsoid;
        const back = impl.toGeodetic(
          e,
          Float64Array.from(impl.toCartesian(e, c.input)),
        );
        let dLon = Math.abs(back.longitude - c.input.longitude);
        if (dLon > Math.PI) {
          dLon = Math.abs(dLon - 2 * Math.PI);
        }
        const reach = e.maximumRadius + Math.abs(c.input.height);
        const ground =
          Math.hypot(
            back.latitude - c.input.latitude,
            dLon * Math.cos(c.input.latitude),
          ) * reach;
        const height = Math.abs(back.height - c.input.height);
        return Math.max(ground, height) / (EPSILON * reach);
      }),
    "core.roundTrip.cartesian": () =>
      maxOver(pointsNearEquator, atPoint, (c) => {
        const e = c.body.ellipsoid;
        const g = impl.toGeodetic(e, c.p);
        const back = impl.toCartesian(e, g);
        const unit = EPSILON * (e.maximumRadius + Math.abs(g.height));
        return Math.max(
          ...[0, 1, 2].map((i) => Math.abs(back[i]! - c.p[i]!) / unit),
        );
      }),
    "core.symmetry.equator": () =>
      maxOver(geodetic, onBody, (c) =>
        mirrored(c, c.input.longitude, -c.input.latitude, [1, 1, -1]),
      ),
    "core.symmetry.meridian": () =>
      maxOver(
        geodetic.filter((c) => c.body.radii[0] === c.body.radii[1]),
        onBody,
        (c) => mirrored(c, -c.input.longitude, c.input.latitude, [1, -1, 1]),
      ),
    "core.eastNorthUp.frame": () =>
      // A body whose first two radii differ has no rigid frame by this
      // formula: east (−y, x, 0) isn't perpendicular to the normal there.
      maxOver(
        points.filter(
          (c) =>
            c.body.radii[0] === c.body.radii[1] &&
            !isOnPolarAxis(c.p[0]!, c.p[1]!),
        ),
        atPoint,
        (c) => {
          const f = impl.eastNorthUp(c.body.ellipsoid, c.p);
          const det =
            f[0]! * (f[5]! * f[10]! - f[9]! * f[6]!) -
            f[4]! * (f[1]! * f[10]! - f[9]! * f[2]!) +
            f[8]! * (f[1]! * f[6]! - f[5]! * f[2]!);
          if (
            !(det > 0) ||
            f[2] !== 0 ||
            f[3] !== 0 ||
            f[7] !== 0 ||
            f[11] !== 0 ||
            f[15] !== 1 ||
            !Object.is(f[12], c.p[0]) ||
            !Object.is(f[13], c.p[1]) ||
            !Object.is(f[14], c.p[2])
          ) {
            // An exact part broken: no tolerance covers it (the largest
            // finite value, since a report's JSON can't hold infinity).
            return Number.MAX_VALUE;
          }
          // The dot products exactly, so the metric adds no rounding of its own.
          const column = (k: number): Real3 => [
            fromDouble(f[k * 4]!),
            fromDouble(f[k * 4 + 1]!),
            fromDouble(f[k * 4 + 2]!),
          ];
          let worst = 0;
          for (let a = 0; a < 3; a++) {
            for (let b = a; b < 3; b++) {
              const dot = dot3(column(a), column(b)) - (a === b ? ONE : 0n);
              worst = Math.max(worst, Math.abs(toDouble(dot)));
            }
          }
          return worst / 2 ** -53;
        },
      ),
    "core.eastNorthUp.polarAxis": () =>
      maxOver(polarAxisPoints(), atPoint, (c) => {
        const f = impl.eastNorthUp(c.body.ellipsoid, c.p);
        // The entries are 0 and ±1 here, so the exact products are exact
        // and every part below is a test of equality.
        const column = (k: number): Real3 => [
          fromDouble(f[k * 4]!),
          fromDouble(f[k * 4 + 1]!),
          fromDouble(f[k * 4 + 2]!),
        ];
        const [east, north, up] = [column(0), column(1), column(2)];
        let broken = 0;
        // Up along the axis, toward the point.
        if (f[8] !== 0 || f[9] !== 0 || f[10] !== Math.sign(c.p[2]!)) {
          broken++;
        }
        // Orthonormal columns.
        for (const [a, b] of [
          [east, east],
          [north, north],
          [up, up],
          [east, north],
          [east, up],
          [north, up],
        ] as const) {
          if (dot3(a, b) !== (a === b ? ONE : 0n)) {
            broken++;
          }
        }
        // North is up × east, so the frame doesn't mirror.
        const upCrossEast = cross3(up, east);
        if (upCrossEast.some((x, i) => x !== north[i])) {
          broken++;
        }
        // The bottom row, and the translation the point itself, bit for bit.
        if (f[3] !== 0 || f[7] !== 0 || f[11] !== 0 || f[15] !== 1) {
          broken++;
        }
        if (![0, 1, 2].every((i) => Object.is(f[12 + i], c.p[i]))) {
          broken++;
        }
        return broken;
      }),
  };
}
