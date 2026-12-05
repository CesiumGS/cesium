# The evidence suite

Tests that back each stated accuracy or correctness property of Cesium 2.0's
code with a measurement a person can audit: which claim, which test, which run
(CS-597; the design is `docs/design/evidence-suite.md`). It starts with the
geodetic math and grows as later work lands.

## What is here

| File                                 | What it is                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exact.ts`                           | The reference: real numbers as BigInt fixed point with 320 fractional bits, with square root, sine, cosine, arctangent and arcsine. No dependency. |
| `geodesy.ts`                         | The exact mathematics of 2.0's ellipsoid functions and east-north-up frame, in those reals.                                                        |
| `measure.ts`                         | The metrics (an error in a claim's unit), `maxOver`, and `recordEvidence`, which hands a measurement to the report.                                |
| `random.ts`                          | A seeded generator, the geodetic samples (poles, equator, antimeridian, fixed edge cases) and `forAll`.                                            |
| `cases.ts`                           | The bodies and the two disjoint samples the geodetic claims are fitted and checked on (`FIT`, `CHECK`).                                            |
| `record.ts`                          | cesium-runtime's geodetic vector record (CS-1825), read as data.                                                                                   |
| `claimChecks.ts`                     | How each geodetic claim is measured, for any implementation: 2.0's, the runtime's record, or a mutant.                                             |
| `report.ts`                          | The report's join (claims with one run's measurements) and its Markdown.                                                                           |
| `*.test.ts`                          | The checks. `exact.test.ts` checks the reference itself; `mutants.test.ts` shows each claim's check failing on a broken implementation.            |
| `test/registry/evidence/claims/*.ts` | The claims, one fragment per item.                                                                                                                 |

The tests are hermetic and run in the `unit` project in a few seconds, so
the affected-tests gate runs them whenever the math or a claim changes.

## The report

```sh
node scripts/evidenceReport.mjs            # summary; report in ~/.cesium-bench/evidence
node scripts/evidenceReport.mjs --print    # the whole report on standard output
```

It runs this folder once with Vitest's JSON reporter, joins each claim with
what its test recorded, and writes `<run ID>.md` and `<run ID>.json`. The run
ID names the time and commit, and ends in `-uncommitted` when the working tree
had changes. A claim holds only when the test it names passed and recorded a
measurement within the claim's own bound, and a sampled claim only when its
bound was also fitted, in the same run, on a sample other than the one
checked. The summary counts the claims that hold by kind, so sampled bounds
are never counted in with exact ones. The report lists the mutants each
claim's check is shown to catch, and says "none yet" where none is. It exits 1
when any claim doesn't hold.

## Reading a claim

A claim (`test/registry/evidence/types.ts`) states a bound in a unit, over a
domain, against a reference, with a basis:

- **sampled:** fitted on one sample and checked on another that shares no
  input with it (the claim's `sample`). Evidence at the check's inputs, not a
  proof, and the statement says so: "at the sampled inputs (seed 5970, 2,100
  cases)".
- **derived:** argued from the arithmetic, the argument in `basisNote`, and
  checked by the test.
- **proved:** proved by a tool whose run the test replays. None yet.
- **exact:** holds with no tolerance, at the inputs the statement names.

Error against the exact value of a formula is the computation's accuracy
against its model. It says nothing about the model's accuracy (how well WGS 84
fits the Earth) or the inputs'. Agreement between two implementations is
neither: `runtimeRecord.test.ts` measures the runtime against the exact value
for that reason, rather than against 2.0.

## Adding a claim

1. Add a fragment named for your item, `test/registry/evidence/claims/CS-<n>.ts`,
   whose default export is a list of `Claim`s. Never edit another item's
   fragment; change a claim you own in yours.
2. Measure it in a test file in this folder: compute the error in the claim's
   unit over a stated, seeded sample, then
   `recordEvidence(task, claim, measurement)` and assert the measurement is
   within `claim.bound`. Use `it.for(...)("%s holds", (id, { task }) => …)` or
   `it("… holds", ({ task }) => …)`, so the test has its task.
3. Fit the bound on one sample and check it on another. 2.0's claims are
   fitted on `FIT` (seed 597) and checked on `CHECK` (seed 5970, which adds
   the fixed edge cases); the runtime's on the record's odd- and
   even-numbered lines (`RECORD_FIT`, `RECORD_CHECK`). Measure on the fit
   sample, set the bound to at least one and a half times its largest error,
   rounded up, and write that largest and the date in `basisNote`. Name both
   samples and the check's case count in `sample`, and say where it was
   checked in the statement, in the words `samplePhrase` gives:
   "at the sampled inputs (seed 5970, 2,100 cases)". `loadClaims` refuses a
   sampled claim without them. The test checks the bound on the check
   sample (`recordEvidence` with the sample's name) and, in a second
   test, that it still meets the rule on the fit sample (`recordFit`). Never
   refit on the check sample: if the check fails, the bound was too tight,
   and the new fit needs a new check sample. Say in `limits` what the claim
   doesn't say.
4. Add a mutant to `mutants.test.ts`: a realistic mistake the check catches.
   A claim no mistake could break is evidence of nothing.
5. If a new test reads a file it doesn't import, or loads the claims (every
   test here does), list it in `test/registry/affected/inputs/` in a fragment
   of your own.
6. Run `node scripts/evidenceReport.mjs` and check your claim holds, with its
   mutant.

Rules that hold for every claim: a bound never claims more than the sample
supports, and is never checked on the data it was set from; a weakness found is stated in the claim, not hidden by its domain;
and the reference is checked before it is trusted (`exact.test.ts`).
