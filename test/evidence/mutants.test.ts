// Each claim's check fails on a broken implementation (CS-597): a bound
// that no plausible bug could break would be evidence of nothing. Each
// mutant here is a realistic mistake (a float32 rounding, a geocentric
// shortcut, a swapped cross product, a sine taken as a shifted cosine, the
// height correction removed as it was before CS-1825, the polar axis's
// north flipped, GRS 80's flattening for WGS 84's), run through the same
// check and bound as the real function (test/evidence/claimChecks.ts). The
// test passes when the mutant breaks the claim, and records the mutant for
// the evidence report.
//
// What this does not show: a mistake smaller than a claim's bound (one more
// rounding, say) passes it. A sampled bound catches what moves the error
// past it, no less. The float32 mutants on the runtime's record are about
// 2²⁹ times past the bounds, so they show its checks aren't vacuous and
// nothing about how fine they are; the one finer runtime mutant (coordinates
// moved up 8 units in the last place) shows the position check resolves a few
// units. The foot's bound is 5 micrometers, so a mistake of a few units in
// the last place (a few nanometers) passes core.foot and runtime.foot.
import { describe, expect, it } from "vitest";
import type { Ellipsoid } from "../../packages/core/src/math/ellipsoid.ts";
import { claimOf, loadClaims } from "../registry/evidence/index.ts";
import { bodyCases, pointCases } from "./cases.ts";
import { readRecord } from "./record.ts";
import {
  CORE,
  exactChecks,
  propertyChecks,
  polarRadius,
  recordChecks,
  WGS84_A,
  wgs84RadiiCheck,
  type GeodeticImplementation,
} from "./claimChecks.ts";
import { isOnPolarAxis } from "../../packages/core/src/math/transforms.ts";
import type { Geodetic, Measurement, MutantRecord } from "./measure.ts";
import { nudge } from "./random.ts";

const { claims } = await loadClaims();
// Every fifth case is enough to break a mutant, and keeps this file fast.
const geodetic = bodyCases().filter((_, i) => i % 5 === 0);
const points = pointCases().filter((_, i) => i % 5 === 0);
const vectors = readRecord();

/** 2.0's cartographicToCartesian, with the sines it uses swapped in. */
function toCartesianWith(
  sinLatitude: (x: number) => number,
  sinLongitude: (x: number) => number,
) {
  return (e: Ellipsoid, g: Geodetic): number[] => {
    const cosLat = Math.cos(g.latitude);
    const n = [
      cosLat * Math.cos(g.longitude),
      cosLat * sinLongitude(g.longitude),
      sinLatitude(g.latitude),
    ];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!);
    const u = n.map((x) => x / length);
    const k = u.map((x, i) => e.radiiSquared[i]! * x);
    const gamma = Math.sqrt(u[0]! * k[0]! + u[1]! * k[1]! + u[2]! * k[2]!);
    return k.map((x, i) => x / gamma + g.height * u[i]!);
  };
}

/** A sine taken as the cosine of its complement: not odd in binary64. */
const shiftedSine = (x: number) => Math.cos(Math.PI / 2 - x);

/** The height before CS-1825: the distance to the unconverged foot, uncorrected. */
function uncorrected(e: Ellipsoid, p: Float64Array): Geodetic {
  const g = CORE.toGeodetic(e, p);
  const s = e.scaleToGeodeticSurface(p, new Float64Array(3))!;
  const h = [p[0]! - s[0]!, p[1]! - s[1]!, p[2]! - s[2]!];
  return {
    ...g,
    height:
      Math.sign(h[0]! * p[0]! + h[1]! * p[1]! + h[2]! * p[2]!) *
      Math.hypot(h[0]!, h[1]!, h[2]!),
  };
}

/** North as east × up: the frame mirrors. */
function northFlipped(e: Ellipsoid, p: Float64Array): Float64Array {
  const f = Float64Array.from(CORE.eastNorthUp(e, p));
  for (const i of [4, 5, 6]) {
    f[i] = -f[i]!;
  }
  return f;
}

/** North's sign flipped on the polar axis only: the frame mirrors there. */
function polarNorthFlipped(e: Ellipsoid, p: Float64Array): ArrayLike<number> {
  return isOnPolarAxis(p[0]!, p[1]!)
    ? northFlipped(e, p)
    : CORE.eastNorthUp(e, p);
}

/** WGS 84's radii with GRS 80's inverse flattening, 298.257222101. */
const grs80Radii = (): [number, number, number] => [
  WGS84_A,
  WGS84_A,
  polarRadius(WGS84_A, {
    numerator: 298_257_222_101n,
    denominator: 1_000_000_000n,
  }),
];

const mutant = (
  over: Partial<GeodeticImplementation>,
): GeodeticImplementation => ({ ...CORE, ...over });

const exact = (over: Partial<GeodeticImplementation>, id: string) =>
  exactChecks(mutant(over), geodetic, points)[id]!;
const property = (over: Partial<GeodeticImplementation>, id: string) =>
  propertyChecks(mutant(over), geodetic, points)[id]!;
const runtimeInFloat32 = (id: string) =>
  recordChecks(vectors, (v) => v.outputs.map(Math.fround))[id]!;

const MUTANTS: readonly {
  readonly claim: string;
  readonly mutant: string;
  readonly measure: () => Measurement;
  /** The fewest cases it must be measured at (default 50). */
  readonly fewest?: number;
}[] = [
  {
    claim: "core.toCartesian.position",
    mutant: "the position rounded to float32",
    measure: exact(
      {
        toCartesian: (e, g) =>
          Array.from(CORE.toCartesian(e, g), (x) => Math.fround(x)),
      },
      "core.toCartesian.position",
    ),
  },
  {
    claim: "core.normal.fromGeodetic",
    mutant: "the latitude's cosine and sine rounded to float32",
    measure: exact(
      {
        normalFromGeodetic: (_e, g) => {
          const cosLat = Math.fround(Math.cos(g.latitude));
          const n = [
            cosLat * Math.cos(g.longitude),
            cosLat * Math.sin(g.longitude),
            Math.fround(Math.sin(g.latitude)),
          ];
          const length = Math.hypot(n[0]!, n[1]!, n[2]!);
          return n.map((x) => x / length);
        },
      },
      "core.normal.fromGeodetic",
    ),
  },
  {
    claim: "core.normal.fromPoint",
    mutant: "the point scaled by 1/r instead of 1/r²",
    measure: exact(
      {
        normalFromPoint: (e, p) => {
          const n = [0, 1, 2].map((i) => p[i]! * e.oneOverRadii[i]!);
          const length = Math.hypot(n[0]!, n[1]!, n[2]!);
          return n.map((x) => x / length);
        },
      },
      "core.normal.fromPoint",
    ),
  },
  {
    claim: "core.toGeodetic.latitude",
    mutant: "geocentric latitude, atan2(z, √(x² + y²))",
    measure: exact(
      {
        toGeodetic: (e, p) => ({
          ...CORE.toGeodetic(e, p),
          latitude: Math.atan2(p[2]!, Math.hypot(p[0]!, p[1]!)),
        }),
      },
      "core.toGeodetic.latitude",
    ),
  },
  {
    claim: "core.toGeodetic.longitude",
    mutant: "the longitude rounded to float32",
    measure: exact(
      {
        toGeodetic: (e, p) => {
          const g = CORE.toGeodetic(e, p);
          return { ...g, longitude: Math.fround(g.longitude) };
        },
      },
      "core.toGeodetic.longitude",
    ),
  },
  {
    claim: "core.toGeodetic.height",
    mutant: "the height without the foot's correction (as before CS-1825)",
    measure: exact({ toGeodetic: uncorrected }, "core.toGeodetic.height"),
  },
  {
    claim: "core.foot",
    mutant: "the foot scaled toward the center (geocentric)",
    measure: exact(
      {
        foot: (e, p) => {
          const r = e.oneOverRadii;
          const scale =
            1 /
            Math.sqrt(
              (p[0]! * r[0]!) ** 2 +
                (p[1]! * r[1]!) ** 2 +
                (p[2]! * r[2]!) ** 2,
            );
          return [...p].map((x) => x * scale);
        },
      },
      "core.foot",
    ),
  },
  {
    claim: "core.eastNorthUp.rotation",
    mutant: "north as east × up instead of up × east",
    measure: exact({ eastNorthUp: northFlipped }, "core.eastNorthUp.rotation"),
  },
  {
    claim: "core.eastNorthUp.polarAxis",
    mutant: "north's sign flipped on the polar axis only",
    measure: property(
      { eastNorthUp: polarNorthFlipped },
      "core.eastNorthUp.polarAxis",
    ),
  },
  {
    claim: "core.wgs84.radii",
    mutant:
      "the polar radius from GRS 80's inverse flattening, 298.257222101 (0.1 millimeters shorter)",
    measure: () => wgs84RadiiCheck(grs80Radii()),
    fewest: 3,
  },
  {
    claim: "runtime.toCartesian.position",
    mutant:
      "the runtime's recorded coordinates, each but zeros moved up 8 units in the last place",
    measure: recordChecks(vectors, (v) =>
      // A zero stays zero: its neighbors are subnormal, below the reference.
      v.outputs.map((x) => (x === 0 ? x : nudge(x, 8))),
    )["runtime.toCartesian.position"]!,
  },
  ...[
    "runtime.toCartesian.position",
    "runtime.normal.fromGeodetic",
    "runtime.normal.fromPoint",
    "runtime.toGeodetic.latitude",
    "runtime.toGeodetic.longitude",
    "runtime.toGeodetic.height",
    "runtime.foot",
    "runtime.eastNorthUp.rotation",
  ].map((id) => ({
    claim: id,
    mutant: "the runtime's recorded outputs rounded to float32",
    measure: runtimeInFloat32(id),
  })),
  {
    claim: "core.roundTrip.geodetic",
    mutant: "the height without the foot's correction (as before CS-1825)",
    measure: property({ toGeodetic: uncorrected }, "core.roundTrip.geodetic"),
  },
  {
    claim: "core.roundTrip.cartesian",
    mutant: "the height without the foot's correction (as before CS-1825)",
    measure: property({ toGeodetic: uncorrected }, "core.roundTrip.cartesian"),
  },
  {
    claim: "core.symmetry.equator",
    mutant: "the latitude's sine as the cosine of its complement",
    measure: property(
      { toCartesian: toCartesianWith(shiftedSine, Math.sin) },
      "core.symmetry.equator",
    ),
  },
  {
    claim: "core.symmetry.meridian",
    mutant: "the longitude's sine as the cosine of its complement",
    measure: property(
      { toCartesian: toCartesianWith(Math.sin, shiftedSine) },
      "core.symmetry.meridian",
    ),
  },
  {
    claim: "core.eastNorthUp.frame",
    mutant: "north as east × up instead of up × east",
    measure: property({ eastNorthUp: northFlipped }, "core.eastNorthUp.frame"),
  },
];

describe("each claim's check fails on a broken implementation", () => {
  it.for(MUTANTS)("$claim fails for $mutant", (m, { task }) => {
    const claim = claimOf(claims, m.claim);
    const measured = m.measure();
    const record: MutantRecord = {
      claim: m.claim,
      mutant: m.mutant,
      measured: measured.max,
      bound: claim.bound,
    };
    (task.meta as { mutant?: MutantRecord }).mutant = record;
    expect(measured.cases).toBeGreaterThanOrEqual(m.fewest ?? 50);
    expect(
      measured.max,
      `the mutant measured ${measured.max} at ${measured.worst}`,
    ).toBeGreaterThan(claim.bound);
  });
});
