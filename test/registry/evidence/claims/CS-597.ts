// The first claims of the evidence suite (CS-597): the floating-point error
// of the ellipsoid functions and local reference frames, in 2.0's TypeScript
// and in cesium-runtime's math crate, against exact real arithmetic; their
// round trips and symmetries; WGS 84's radii; and the checks on the
// reference itself.
//
// A bound marked `sampled` is fitted on one sample and checked on another
// that shares no input with it (`sample`): at least one and a half times the
// largest error on the fit sample, rounded up, and its test checks it on
// the check sample. 2.0's are fitted on seed 597's seeded cases and checked
// on seed 5970's, which add the fixed edge cases (test/evidence/cases.ts);
// the runtime's on its record's odd-numbered lines and checked on its
// even-numbered ones. It is evidence at those inputs, not a proof for every
// input: each statement says so, and a proof is CS-597's follow-up work
// (Gappa or FPTaylor, docs/design/evidence-suite.md).
import type { Claim, ClaimSample } from "../types.ts";

const CORE_ELLIPSOID = "packages/core/src/math/ellipsoid.ts";
const RUNTIME_ELLIPSOID = "cesium-runtime/crates/math/src/ellipsoid.rs";
const EXACT =
  "Exact real arithmetic at the same binary64 inputs (test/evidence/exact.ts, 320 fractional bits)";
const MODEL_ONLY =
  "Floating-point error against the formula's own exact value only. It says nothing about how well the ellipsoid models the body (the datum's accuracy), or about the error of the inputs. The reference takes the radii from the code; core.wgs84.radii checks WGS 84's against its definition.";
const BODIES = "WGS 84, the Moon's sphere and a triaxial test body";
const INVERSE_DOMAIN =
  "Points outside the center's scaled region, Σ(pᵢ/rᵢ)² ≥ 0.1. Within it (about 2,000 km of Earth's center) the function scales the point toward the center, as 1.x does, so the result isn't geodetic and no claim covers it.";
const RECORD_SAMPLE =
  "The record's vectors for the function, on the same three bodies (cesium-runtime/crates/math/vectors/geodetic.txt, CS-1825), less any refusal";

/** 2.0's samples: fitted on seed 597, checked on seed 5970. */
const seeded = (cases: number): ClaimSample => ({
  fit: "seed 597",
  check: "seed 5970",
  cases,
});

/** The runtime's samples: the record's two halves, by line. */
const recorded = (cases: number): ClaimSample => ({
  fit: "the record's odd-numbered lines",
  check: "the record's even-numbered lines",
  cases,
});

const FITTED = "Fitted on seed 597's seeded cases on 2026-12-05:";
const RECORD_FITTED =
  "Fitted on the record's odd-numbered lines on 2026-12-05:";

const claims: readonly Claim[] = [
  {
    id: "core.toCartesian.position",
    subject: `Ellipsoid.cartographicToCartesian (${CORE_ELLIPSOID})`,
    statement:
      "Each Earth-fixed coordinate is within 3 units of exact at the sampled inputs (seed 5970, 1,110 cases), a unit being 2⁻⁵² × (the largest radius + |height|) meters: about 4.2 nanometers on Earth's surface.",
    bound: 3,
    unit: "2⁻⁵² × (largest radius + |height|) m, per coordinate",
    domain: `Longitude and latitude anywhere; heights from −11 km to 40,000 km on ${BODIES} (−10 km to 10,000 km on the Moon).`,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(1110),
    basisNote: `${FITTED} largest 1.37 over 990 cases (330 per body: a quarter uniform in latitude, a quarter within 1° of a pole, a quarter within 1° of the equator and a quarter from 2⁻³⁰ to 2⁻⁵ radians of a pole), so at least 2.06. Checked on seed 5970's 990, with 120 fixed edge cases.`,
    limits: MODEL_ONLY,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.normal.fromGeodetic",
    subject: `Ellipsoid.geodeticSurfaceNormalCartographic (${CORE_ELLIPSOID})`,
    statement:
      "Each component of the unit normal at a longitude and latitude is within 4 × 2⁻⁵³ of exact at the sampled inputs (seed 5970, 1,110 cases).",
    bound: 4,
    unit: "2⁻⁵³, per component (absolute; a component is at most 1)",
    domain: "Longitude and latitude anywhere.",
    reference: EXACT,
    basis: "sampled",
    sample: seeded(1110),
    basisNote: `${FITTED} largest 2.24 over 990 cases, so at least 3.36. The same bound as test/runtimeMathRecord.test.ts's agreement bound (2⁻⁵¹).`,
    limits: MODEL_ONLY,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.normal.fromPoint",
    subject: `Ellipsoid.geodeticSurfaceNormal (${CORE_ELLIPSOID})`,
    statement:
      "Each component of the unit normal through an Earth-fixed point is within 4 × 2⁻⁵³ of exact at the sampled inputs (seed 5970, 2,100 cases).",
    bound: 4,
    unit: "2⁻⁵³, per component",
    domain: `${INVERSE_DOMAIN}`,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 1.99 over 1,980 points, so at least 2.99.`,
    limits: MODEL_ONLY,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.toGeodetic.latitude",
    subject: `Ellipsoid.cartesianToCartographic, its latitude (${CORE_ELLIPSOID})`,
    statement:
      "The latitude is within 16 × 2⁻⁵³ ÷ max(cos φ, 2⁻²⁷) radians of exact at the sampled inputs (seed 5970, 2,100 cases): on Earth's surface about 11 nanometers at the equator and 0.65 micrometers at 89°. Within about 2⁻²⁶·⁵ radians (about 7 centimeters on Earth) of a pole the normal's z rounds to 1 and the latitude snaps to ±90°, so the error there is at most the distance to the pole.",
    bound: 16,
    unit: "2⁻⁵³ ÷ max(cos φ, 2⁻²⁷) radians, φ the exact latitude",
    domain: INVERSE_DOMAIN,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 4.49 over 1,980 points, so at least 6.74. The bound is the runtime's (runtime.toGeodetic.latitude, fitted at 10.49 on its own fit sample), looser than this fit asks, and the check shows why the margin matters: seed 5970 reached 7.99 on 2026-12-05, 1.8 times the fit, past what a bound of 7 would allow. The error has a long tail toward the poles, so a new seed may reach further. Of the fit's points, 746 lie from 2⁻³⁰ to 2⁻⁵ radians of a pole: there the largest ground error was about 8.7 centimeters, at 1.4 × 10⁻⁸ radians (about 9 centimeters) from the pole. The latitude is arcsin(n_z), whose condition grows as 1 ÷ cos φ toward a pole. 1.x computes it the same way. The arctangent of n_z over the length of (n_x, n_y) doesn't have the weakness; changing it is a follow-up of CS-597's.`,
    limits: `${MODEL_ONLY} The bound's unit grows toward the poles by design: it states the arcsine's weakness, it doesn't hide it.`,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.toGeodetic.longitude",
    subject: `Ellipsoid.cartesianToCartographic, its longitude (${CORE_ELLIPSOID})`,
    statement:
      "The longitude's error times cos φ, the ground arc it moves, is within 8 × 2⁻⁵³ radians at the sampled inputs (seed 5970, 2,100 cases): about 5.7 nanometers on Earth's surface.",
    bound: 8,
    unit: "2⁻⁵³ radians of |Δλ| × cos φ (taken across the antimeridian's cut)",
    domain: INVERSE_DOMAIN,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 4.16 over 1,980 points, so at least 6.24.`,
    limits: `${MODEL_ONLY} At a pole the longitude is arbitrary, and the claim, weighted by cos φ, says nothing about it.`,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.toGeodetic.height",
    subject: `Ellipsoid.cartesianToCartographic, its height (${CORE_ELLIPSOID})`,
    statement:
      "The height is within 2 units of exact at the sampled inputs (seed 5970, 2,100 cases), a unit being 2⁻⁵² × (the largest radius + |height|) meters: about 2.8 nanometers near Earth's surface.",
    bound: 2,
    unit: "2⁻⁵² × (largest radius + |height|) m",
    domain: INVERSE_DOMAIN,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 0.99 over 1,980 points, so at least 1.49. The height adds back the foot's distance from the surface (CS-1825's correction); without it the height errs by up to 3 micrometers, and test/evidence/mutants.test.ts shows this claim failing then.`,
    limits: MODEL_ONLY,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.foot",
    subject: `Ellipsoid.scaleToGeodeticSurface (${CORE_ELLIPSOID})`,
    statement:
      "Each coordinate of the foot of the normal is within 5,000 nanometers (5 micrometers) of exact at the sampled inputs (seed 5970, 2,100 cases).",
    bound: 5000,
    unit: "nanometers, per coordinate",
    domain: INVERSE_DOMAIN,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 3,063 nanometers over 1,980 points, so at least 4,595. Newton's loop stops on a test of the step before it without applying that step (1.x's algorithm), so the foot can sit micrometers off; cartesianToCartographic corrects the height for it, and the latitude's bound absorbs it.`,
    limits: `${MODEL_ONLY} A thousand times looser than the other claims, by the stopping test, not by rounding, so a mistake of a few units in the last place passes it.`,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.eastNorthUp.rotation",
    subject:
      "eastNorthUpToFixedFrame, its rotation (packages/core/src/math/transforms.ts)",
    statement:
      "Each entry of the east, north and up columns is within 6 × 2⁻⁵³ of exact at the sampled inputs (seed 5970, 2,100 cases).",
    bound: 6,
    unit: "2⁻⁵³, per entry",
    domain: `${INVERSE_DOMAIN} Off the polar axis (on it the frame is a fixed special case, core.eastNorthUp.polarAxis).`,
    reference: EXACT,
    basis: "sampled",
    sample: seeded(2100),
    basisNote: `${FITTED} largest 3.69 over 1,980 points, so at least 5.54.`,
    limits: `${MODEL_ONLY} It measures the formula's rounding only: on a body whose first two radii differ, the formula's frame isn't orthonormal (core.eastNorthUp.frame).`,
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "core.wgs84.radii",
    subject: `Ellipsoid.WGS84's radii (${CORE_ELLIPSOID})`,
    statement:
      "Ellipsoid.WGS84's radii are WGS 84's, each the binary64 nearest its exact value: a = 6,378,137 meters for the first two, and b = a(1 − f) with 1/f = 298.257223563 for the third (about 6,356,752.314245 meters).",
    bound: 0,
    unit: "radii that differ",
    domain: "The three radii of Ellipsoid.WGS84.",
    reference:
      "WGS 84's defining parameters as its standard (NIMA TR8350.2) states them, written into test/evidence/claimChecks.ts, not read from Ellipsoid.WGS84; b computed exactly and rounded once",
    basis: "exact",
    basisNote:
      "Every other claim's reference takes the radii from the code, so a wrong constant would pass them all. This one fails it, as its mutant (GRS 80's flattening) shows.",
    limits:
      "Checks WGS 84's constants only. The Moon's sphere and the triaxial test body are test inputs, not claims about a body.",
    test: "test/evidence/geodetic.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.toCartesian.position",
    subject: `cartographic_to_cartesian (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded Earth-fixed coordinates are within 3 units of exact at the sampled inputs (the record's even-numbered lines, 171 cases), the same bound as 2.0's (core.toCartesian.position).",
    bound: 3,
    unit: "2⁻⁵² × (largest radius + |height|) m, per coordinate",
    domain: `${RECORD_SAMPLE}.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(171),
    basisNote: `${RECORD_FITTED} largest 1.40 over 171 vectors, so at least 2.10.`,
    limits: `${MODEL_ONLY} The record is the native arm64 build's output; scripts/math-vectors.mjs shows wasm32 bit-identical at these vectors, and other targets wait on CS-1812.`,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.normal.fromGeodetic",
    subject: `geodetic_surface_normal_cartographic (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded normals at a longitude and latitude are within 4 × 2⁻⁵³ of exact, per component, at the sampled inputs (the record's even-numbered lines, 171 cases).",
    bound: 4,
    unit: "2⁻⁵³, per component",
    domain: `${RECORD_SAMPLE}.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(171),
    basisNote: `${RECORD_FITTED} largest 2.00 over 171 vectors, so at least 3.00.`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.normal.fromPoint",
    subject: `geodetic_surface_normal (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded normals through an Earth-fixed point are within 4 × 2⁻⁵³ of exact, per component, at the sampled inputs (the record's even-numbered lines, 128 cases).",
    bound: 4,
    unit: "2⁻⁵³, per component",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain (Σ(pᵢ/rᵢ)² ≥ 0.1).`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(128),
    basisNote: `${RECORD_FITTED} largest 2.13 over 126 vectors, so at least 3.20.`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.toGeodetic.latitude",
    subject: `cartesian_to_cartographic, its latitude (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded latitudes are within 16 × 2⁻⁵³ ÷ max(cos φ, 2⁻²⁷) radians of exact at the sampled inputs (the record's even-numbered lines, 128 cases), the same bound as 2.0's.",
    bound: 16,
    unit: "2⁻⁵³ ÷ max(cos φ, 2⁻²⁷) radians",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(128),
    basisNote: `${RECORD_FITTED} largest 10.49 over 126 vectors, so at least 15.74. The runtime is a port of 2.0's arithmetic, so it shares the arcsine's weakness near the poles (core.toGeodetic.latitude).`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.toGeodetic.longitude",
    subject: `cartesian_to_cartographic, its longitude (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded longitudes, times cos φ, are within 8 × 2⁻⁵³ radians of exact at the sampled inputs (the record's even-numbered lines, 128 cases).",
    bound: 8,
    unit: "2⁻⁵³ radians of |Δλ| × cos φ",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(128),
    basisNote: `${RECORD_FITTED} largest 2.23 over 126 vectors, so at least 3.35. The bound is 2.0's (core.toGeodetic.longitude), looser than this fit asks: the even-numbered lines reached 4.20 on 2026-12-05, 1.9 times the fit, past what a bound of 4 would allow.`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.toGeodetic.height",
    subject: `cartesian_to_cartographic, its height (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded heights are within 2 × 2⁻⁵² × (the largest radius + |height|) meters of exact at the sampled inputs (the record's even-numbered lines, 128 cases).",
    bound: 2,
    unit: "2⁻⁵² × (largest radius + |height|) m",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(128),
    basisNote: `${RECORD_FITTED} largest 0.84 over 126 vectors, so at least 1.26.`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.foot",
    subject: `scale_to_geodetic_surface (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded feet are within 5,000 nanometers (5 micrometers) of exact, per coordinate, at the sampled inputs (the record's even-numbered lines, 128 cases), the same bound as 2.0's.",
    bound: 5000,
    unit: "nanometers, per coordinate",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(128),
    basisNote: `${RECORD_FITTED} largest 2,731 nanometers over 126 vectors, so at least 4,097, by the same stopping test as 2.0's (core.foot).`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "runtime.eastNorthUp.rotation",
    subject: `east_north_up_to_fixed, its rotation (${RUNTIME_ELLIPSOID}), its recorded outputs`,
    statement:
      "The runtime's recorded east, north and up columns are within 6 × 2⁻⁵³ of exact, per entry, at the sampled inputs (the record's even-numbered lines, 122 cases).",
    bound: 6,
    unit: "2⁻⁵³, per entry",
    domain: `${RECORD_SAMPLE}, in the inverse claims' domain and off the polar axis.`,
    reference: EXACT,
    basis: "sampled",
    sample: recorded(122),
    basisNote: `${RECORD_FITTED} largest 3.10 over 120 vectors, so at least 4.65.`,
    limits: MODEL_ONLY,
    test: "test/evidence/runtimeRecord.test.ts",
    item: "CS-597",
  },
  {
    id: "core.roundTrip.geodetic",
    subject: `Ellipsoid.cartographicToCartesian, then cartesianToCartographic (${CORE_ELLIPSOID})`,
    statement:
      "A geodetic point taken to Earth-fixed and back lands within 5 units of where it started, on the ground and in height, at the sampled inputs (seed 5970, 511 cases), a unit being 2⁻⁵² × (the largest radius + |height|) meters: about 7 nanometers near Earth's surface. For latitudes within 80° of the equator.",
    bound: 5,
    unit: "2⁻⁵² × (largest radius + |height|) m: the larger of the ground distance, at that reach, and the height's change",
    domain: `Latitudes within 80° of the equator, heights from −11 km to 40,000 km, on ${BODIES} (−10 km to 10,000 km on the Moon).`,
    reference:
      "The starting point (a property of 2.0's own functions, no outside reference)",
    basis: "sampled",
    sample: seeded(511),
    basisNote: `${FITTED} largest 3.01 over 466 cases, so at least 4.52. The least headroom of the sampled claims: seed 5970 reached 3.50, and a probe at seeds 4,000, 8,000, 12,000 and 16,000 reached 4.00 (seed 12,000) on 2026-12-05. A fresh seed each night (F3) may cross it; if one does, the bound is refitted on a larger sample and recorded with its seeds, not raised quietly. Toward the poles the latitude's arcsine weakens the round trip as 1 ÷ cos φ (core.toGeodetic.latitude), so the domain stops at 80°.`,
    limits:
      "Agreement of a computation with its own inverse: it shows the two are consistent, not that either is right. The exact claims say how close each is to the model's true value.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "core.roundTrip.cartesian",
    subject: `Ellipsoid.cartesianToCartographic, then cartographicToCartesian (${CORE_ELLIPSOID})`,
    statement:
      "An Earth-fixed point taken to geodetic and back lands within 8 units of where it started, per coordinate, at the sampled inputs (seed 5970, 1,241 cases), a unit being 2⁻⁵² × (the largest radius + |height|) meters. For points within 80° of the equator.",
    bound: 8,
    unit: "2⁻⁵² × (largest radius + |height|) m, per coordinate",
    domain: `${INVERSE_DOMAIN} Within 80° of the equator by geocentric latitude.`,
    reference: "The starting point (a property of 2.0's own functions)",
    basis: "sampled",
    sample: seeded(1241),
    basisNote: `${FITTED} largest 3.71 over 1,202 points, so at least 5.57.`,
    limits:
      "Consistency of a function with its inverse, not accuracy. Near a pole the latitude's arcsine moves the point along the ground by up to its distance from the pole, so the domain stops at 80°.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "core.symmetry.equator",
    subject: `Ellipsoid.cartographicToCartesian (${CORE_ELLIPSOID})`,
    statement:
      "At the seeded cases of seed 5970 (1,110), mirroring the latitude mirrors the point across the equator exactly: (λ, −φ, h) gives (x, y, −z), equal as numbers.",
    bound: 0,
    unit: "coordinates that differ",
    domain: `The seeded geodetic cases on ${BODIES}.`,
    reference: "The mirrored case's own result",
    basis: "exact",
    basisNote:
      "Holds while sine is odd and cosine even in the engine's Math (V8's are), and the arithmetic after them is symmetric.",
    limits:
      "An exact property at those inputs, not a proof for every input. Equal as numbers, not bit for bit: on the equator below the surface, z is 0 + (−0) = 0 both ways, where the mirror would make one −0.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "core.symmetry.meridian",
    subject: `Ellipsoid.cartographicToCartesian (${CORE_ELLIPSOID})`,
    statement:
      "At the seeded cases of seed 5970 on bodies whose first two radii are equal (740), mirroring the longitude mirrors the point across the prime meridian's plane exactly: (−λ, φ, h) gives (x, −y, z), equal as numbers.",
    bound: 0,
    unit: "coordinates that differ",
    domain: "The seeded geodetic cases on WGS 84 and the Moon's sphere.",
    reference: "The mirrored case's own result",
    basis: "exact",
    basisNote: "Holds while sine is odd and cosine even in the engine's Math.",
    limits:
      "An exact property at those inputs, not a proof for every input. Equal as numbers, not bit for bit: a zero's sign may differ, as for core.symmetry.equator.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "core.eastNorthUp.frame",
    subject: "eastNorthUpToFixedFrame (packages/core/src/math/transforms.ts)",
    statement:
      "On a body whose first two radii are equal, the frame is a rigid placement at the sampled inputs (seed 5970, 1,400 cases): its columns are orthonormal within 12 × 2⁻⁵³, it doesn't mirror, east is level (its z exactly 0), the translation is the point itself, bit for bit, and the bottom row is exactly (0, 0, 0, 1).",
    bound: 12,
    unit: "2⁻⁵³, the largest |cᵢ · cⱼ − δᵢⱼ| over the three columns",
    domain: `${INVERSE_DOMAIN} WGS 84 and the Moon's sphere, off the polar axis.`,
    reference: "The frame's own definition (a property, no outside reference)",
    basis: "sampled",
    sample: seeded(1400),
    basisNote: `${FITTED} largest 7.45 over 1,320 points, so at least 11.2. The exact parts held at every point.`,
    limits:
      "A property of the frame, not its accuracy: core.eastNorthUp.rotation is that. On a triaxial body the formula's east, (−y, x, 0) normalized, isn't perpendicular to the normal: on the triaxial test body their dot product reached about 0.0013 (0.07°) on 2026-12-05. 1.x's formula is the same. A follow-up of CS-597's.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "core.eastNorthUp.polarAxis",
    subject:
      "eastNorthUpToFixedFrame on the polar axis (packages/core/src/math/transforms.ts)",
    statement:
      "At 180 fixed points on the polar axes of the three test bodies, the frame is exactly a rigid placement: up is (0, 0, ±1), toward the point; the columns are orthonormal; north is up × east, so the frame doesn't mirror; the bottom row is (0, 0, 0, 1); and the translation is the point itself, bit for bit.",
    bound: 0,
    unit: "parts of the frame broken, at the worst point",
    domain:
      "Points with |x| and |y| at most 10⁻¹⁴ m (isOnPolarAxis), at both poles of each body, 1 km below and above them, at its highest height, and a third and a tenth of the way out from the center (test/evidence/cases.ts, polarAxisPoints).",
    reference: "The frame's own definition (a property, no outside reference)",
    basis: "exact",
    basisNote:
      "On the axis the function takes a fixed special case (1.x's): its entries are 0 and ±1, so each part is a test of equality, and the reference's exact products add no rounding.",
    limits:
      "The east it picks is a convention (at a pole every level direction is east); the claim doesn't fix which one, only that the frame is rigid and right-handed. The center of the body is a third special case, which no claim covers.",
    test: "test/evidence/properties.test.ts",
    item: "CS-597",
  },
  {
    id: "reference.sqrt",
    subject:
      "The reference's square root and rounding (test/evidence/exact.ts)",
    statement:
      "The reference's square root, rounded to binary64, is IEEE 754's correctly rounded square root bit for bit, at 2,000 seeded inputs from 2⁻⁴⁰ to 2⁶¹.",
    bound: 0,
    unit: "bits",
    domain: "2,000 seeded inputs, a log-uniform spread.",
    reference: "Math.sqrt, which IEEE 754 requires to be correctly rounded",
    basis: "exact",
    basisNote:
      "Checks the reference's conversion, square root and rounding against a result the standard fixes exactly.",
    limits:
      "Checks the parts of the reference IEEE 754 pins down. The transcendental parts are checked by identities and the outside heights (reference.height).",
    test: "test/evidence/exact.test.ts",
    item: "CS-597",
  },
  {
    id: "reference.height",
    subject: "The reference's geodetic height (test/evidence/geodesy.ts)",
    statement:
      "Given the same decimal inputs, the reference's heights, rounded to binary64, equal the heights an outside reference computed to 40 digits (Python's decimal module), bit for bit, at the five points of test/ellipsoidHeight.test.ts.",
    bound: 0,
    unit: "bits",
    domain:
      "Five WGS 84 points near the equator, 1 km above or below the surface.",
    reference:
      "Python's decimal module, 40 digits (test/ellipsoidHeight.test.ts)",
    basis: "exact",
    basisNote:
      "An independent computation, by other code in another language. The outside reference read each coordinate as its decimal text, not as the binary64 value that text parses to; the two differ by up to half a unit in the last place (0.47 nanometers), and so do the heights. Measured on 2026-12-05: from the binary64 values, the reference's heights differ from the outside ones by 0.04 to 0.44 nanometers.",
    limits:
      "Five points. The reference's other functions are checked by identities.",
    test: "test/evidence/exact.test.ts",
    item: "CS-597",
  },
];

export default claims;
