import type { Inputs } from "../../../affected.ts";

// The evidence suite (CS-597). Each test loads its claims from
// test/registry/evidence/claims/ by a folder read (loadFragments), which
// `vitest related` doesn't follow, so a changed claim runs the tests that
// measure claims. The two that read cesium-runtime's geodetic record are
// found by the detector; the rest are listed by hand.
const CLAIMS = "test/registry/evidence/claims/**";
const RECORD = "cesium-runtime/crates/math/vectors/geodetic.txt";

export default [
  {
    file: "test/evidence/runtimeRecord.test.ts",
    why: "reads cesium-runtime's geodetic vector record and measures the runtime's recorded outputs against exact real arithmetic, by the claims in test/registry/evidence/claims/",
    inputs: [RECORD, CLAIMS],
  },
  {
    file: "test/evidence/mutants.test.ts",
    why: "reads cesium-runtime's geodetic vector record, and shows each claim in test/registry/evidence/claims/ failing on a broken implementation",
    inputs: [RECORD, CLAIMS],
  },
  {
    file: "test/evidence/geodetic.test.ts",
    why: "measures 2.0's ellipsoid math by the claims in test/registry/evidence/claims/, which it loads by a folder read the detector doesn't see",
    inputs: [CLAIMS],
    hand: true,
  },
  {
    file: "test/evidence/properties.test.ts",
    why: "checks the property claims in test/registry/evidence/claims/, which it loads by a folder read the detector doesn't see",
    inputs: [CLAIMS],
    hand: true,
  },
  {
    file: "test/evidence/exact.test.ts",
    why: "checks the reference's claims in test/registry/evidence/claims/, which it loads by a folder read the detector doesn't see",
    inputs: [CLAIMS],
    hand: true,
  },
  {
    file: "test/evidence/report.test.ts",
    why: "checks that the claims in test/registry/evidence/claims/ are well formed, loading them by a folder read the detector doesn't see",
    inputs: [CLAIMS],
    hand: true,
  },
  {
    file: "test/evidenceOutDir.test.ts",
    why: "runs the evidence report's output guard against temporary folders and git working trees it makes, and git itself, so it runs when the guard changes",
    inputs: ["scripts/evidenceOutDir.mjs"],
  },
] satisfies readonly Inputs[];
