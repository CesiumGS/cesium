// cesium-runtime's recorded outputs against exact real arithmetic (CS-597).
//
// The runtime's math crate writes its outputs at fixed inputs to
// cesium-runtime/crates/math/vectors/geodetic.txt (CS-1825), and
// test/runtimeMathRecord.test.ts checks that 2.0's TypeScript agrees with
// them. Agreement between two computations says neither is right. This test
// measures the runtime's outputs against the exact value, so each
// implementation is held to the same stated bounds on its own. No Rust is
// needed: the record is read as data. Each bound is fitted on the record's
// odd-numbered lines and checked on its even-numbered ones.
import { describe, expect, it } from "vitest";
import { claimOf, loadClaims } from "../registry/evidence/index.ts";
import { readRecord, RECORD_CHECK, RECORD_FIT } from "./record.ts";
import { answered, recordChecks } from "./claimChecks.ts";
import { FIT_MARGIN, recordEvidence, recordFit } from "./measure.ts";

const { claims } = await loadClaims();
const vectors = readRecord();
const CHECKS = recordChecks(vectors.filter(RECORD_CHECK.keeps));
const FITS = recordChecks(vectors.filter(RECORD_FIT.keeps));

describe("cesium-runtime's recorded geodetic outputs against exact real arithmetic", () => {
  it("reads every function the claims measure, with vectors on each", () => {
    for (const name of [
      "cartographic_to_cartesian",
      "geodetic_surface_normal_cartographic",
      "geodetic_surface_normal",
      "cartesian_to_cartographic",
      "scale_to_geodetic_surface",
      "east_north_up_to_fixed",
    ]) {
      expect(
        answered(vectors, name, false).length,
        name,
      ).toBeGreaterThanOrEqual(250);
    }
  });

  it.for(Object.keys(FITS))(
    "%s's bound is fitted on its fit sample",
    (id, { task }) => {
      const claim = claimOf(claims, id);
      expect(claim.sample?.fit).toBe(RECORD_FIT.name);
      const fit = recordFit(task, claim, FITS[id]!(), RECORD_FIT.name);
      expect(
        claim.bound,
        `${id}: the fit's largest is ${fit.measured}, at ${fit.worst}`,
      ).toBeGreaterThanOrEqual(FIT_MARGIN * fit.measured);
    },
  );

  it.for(Object.keys(CHECKS))("%s holds", (id, { task }) => {
    const claim = claimOf(claims, id);
    expect(claim.test).toBe("test/evidence/runtimeRecord.test.ts");
    expect(claim.sample?.check).toBe(RECORD_CHECK.name);
    const evidence = recordEvidence(
      task,
      claim,
      CHECKS[id]!(),
      RECORD_CHECK.name,
    );
    expect(evidence.cases).toBeGreaterThanOrEqual(100);
    expect(evidence.cases).toBe(claim.sample?.cases);
    expect(
      evidence.measured,
      `${id}: worst at ${evidence.worst}, ${evidence.measured} against a bound of ${claim.bound} (${claim.unit})`,
    ).toBeLessThanOrEqual(claim.bound);
  });
});
