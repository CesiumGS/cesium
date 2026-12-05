// 2.0's ellipsoid functions and east-north-up frame against exact real
// arithmetic (CS-597). Each test measures one claim of
// test/registry/evidence/claims/ over seeded cases on three bodies
// (test/evidence/claimChecks.ts says how), records what it measured for
// the evidence report, and fails, naming the worst case's inputs in hex,
// when the measurement passes the claim's bound. Each bound is fitted on
// one seed (FIT) and checked on another (CHECK), which share no input.
import { describe, expect, it } from "vitest";
import { Ellipsoid } from "../../packages/core/src/math/ellipsoid.ts";
import { claimOf, loadClaims } from "../registry/evidence/index.ts";
import { bodyCases, CHECK, FIT, pointCases } from "./cases.ts";
import { CORE, exactChecks, wgs84RadiiCheck } from "./claimChecks.ts";
import { FIT_MARGIN, recordEvidence, recordFit } from "./measure.ts";
import { hex } from "./random.ts";

const { claims } = await loadClaims();
const geodetic = bodyCases(CHECK);
const points = pointCases(CHECK);
const CHECKS = exactChecks(CORE, geodetic, points);
const FITS = exactChecks(CORE, bodyCases(FIT), pointCases(FIT));

describe("2.0's ellipsoid math against exact real arithmetic", () => {
  it("measures enough cases on each of the three bodies", () => {
    expect(geodetic.length).toBeGreaterThanOrEqual(1000);
    expect(points.length).toBeGreaterThanOrEqual(2000);
    for (const name of new Set(points.map((c) => c.body.name))) {
      expect(
        points.filter((c) => c.body.name === name).length,
        name,
      ).toBeGreaterThanOrEqual(600);
    }
  });

  it("fits on a sample that shares no input with the check", () => {
    const key = (body: string, xs: readonly number[]) =>
      `${body} ${xs.map(hex).join(" ")}`;
    const checked = new Set([
      ...geodetic.map((c) =>
        key(c.body.name, [c.input.longitude, c.input.latitude, c.input.height]),
      ),
      ...points.map((c) => key(c.body.name, [...c.p])),
    ]);
    const shared = [
      ...bodyCases(FIT).map((c) =>
        key(c.body.name, [c.input.longitude, c.input.latitude, c.input.height]),
      ),
      ...pointCases(FIT).map((c) => key(c.body.name, [...c.p])),
    ].filter((k) => checked.has(k));
    expect(shared).toEqual([]);
  });

  it.for(Object.keys(FITS))(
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
    expect(claim.test).toBe("test/evidence/geodetic.test.ts");
    expect(claim.sample?.check).toBe(CHECK.name);
    const evidence = recordEvidence(task, claim, CHECKS[id]!(), CHECK.name);
    expect(evidence.cases).toBe(claim.sample?.cases);
    expect(
      evidence.measured,
      `${id}: worst at ${evidence.worst}, ${evidence.measured} against a bound of ${claim.bound} (${claim.unit})`,
    ).toBeLessThanOrEqual(claim.bound);
  });

  it("core.wgs84.radii holds", ({ task }) => {
    const claim = claimOf(claims, "core.wgs84.radii");
    expect(claim.test).toBe("test/evidence/geodetic.test.ts");
    const r = Ellipsoid.WGS84.radii;
    const evidence = recordEvidence(
      task,
      claim,
      wgs84RadiiCheck([r[0]!, r[1]!, r[2]!]),
    );
    expect(evidence.measured, evidence.worst).toBeLessThanOrEqual(claim.bound);
  });
});
