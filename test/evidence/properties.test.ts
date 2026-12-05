// Properties of 2.0's geodetic functions that need no outside reference
// (CS-597): round trips within their bound, mirror symmetries, and the
// east-north-up frame's rigidity off the polar axis and on it. Each test
// checks one claim of test/registry/evidence/claims/ over seeded cases
// (test/evidence/claimChecks.ts says how), and a failure names the worst
// case's inputs in hex so it reproduces. A sampled bound is fitted on one
// seed (FIT) and checked on another (CHECK).
import { describe, expect, it } from "vitest";
import { claimOf, loadClaims } from "../registry/evidence/index.ts";
import { bodyCases, CHECK, FIT, pointCases } from "./cases.ts";
import { CORE, propertyChecks } from "./claimChecks.ts";
import { FIT_MARGIN, recordEvidence, recordFit } from "./measure.ts";

const { claims } = await loadClaims();
const CHECKS = propertyChecks(CORE, bodyCases(CHECK), pointCases(CHECK));
const FITS = propertyChecks(CORE, bodyCases(FIT), pointCases(FIT));
const sampled = (id: string) => claimOf(claims, id).basis === "sampled";

/** The fewest cases each property is checked at. */
const ENOUGH: Readonly<Record<string, number>> = {
  "core.roundTrip.geodetic": 500,
  "core.roundTrip.cartesian": 1200,
  "core.symmetry.equator": 1000,
  "core.symmetry.meridian": 700,
  "core.eastNorthUp.frame": 1300,
  "core.eastNorthUp.polarAxis": 180,
};

describe("properties of 2.0's geodetic functions", () => {
  it.for(Object.keys(FITS).filter(sampled))(
    "%s's bound is fitted on its fit sample",
    (id, { task }) => {
      const claim = claimOf(claims, id);
      expect(claim.sample?.fit).toBe(FIT.name);
      const fit = recordFit(task, claim, FITS[id]!(), FIT.name);
      expect(
        claim.bound,
        `${id}: the fit's largest is ${fit.measured}, at ${fit.worst}`,
      ).toBeGreaterThanOrEqual(FIT_MARGIN * fit.measured);
    },
  );

  it.for(Object.keys(CHECKS))("%s holds", (id, { task }) => {
    const claim = claimOf(claims, id);
    expect(claim.test).toBe("test/evidence/properties.test.ts");
    const evidence = recordEvidence(
      task,
      claim,
      CHECKS[id]!(),
      // The polar axis's points are fixed ones, not CHECK's.
      id === "core.eastNorthUp.polarAxis" ? undefined : CHECK.name,
    );
    expect(evidence.cases).toBeGreaterThanOrEqual(ENOUGH[id]!);
    if (claim.sample) {
      expect(claim.sample.check).toBe(CHECK.name);
      expect(evidence.cases).toBe(claim.sample.cases);
    }
    expect(
      evidence.measured,
      `${id}: worst at ${evidence.worst}, ${evidence.measured} against a bound of ${claim.bound} (${claim.unit})`,
    ).toBeLessThanOrEqual(claim.bound);
  });
});
