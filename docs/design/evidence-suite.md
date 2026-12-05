# The evidence suite: what would convince the 1.x team, and how each piece is checked (design note, 2026-12-05)

**What this holds:** The design CS-597 asks for, as the owner widened it on 2026-12-05: each kind of evidence that Cesium 2.0's code is correct, prioritized for geospatial math, transforms and accuracy; what each shows, how it is measured, where it runs, how a reader sees it, and what it costs. It also describes the first runnable evidence suite, built with this note in `test/evidence/`, which later work extends as it lands. The questions to ask the 1.x team are drafted in section 3 for the owner to send; until they answer, the suite works from the assumptions stated there. The decisions for the owner are in section 10, the follow-up work in section 9.

**Read first:** "At a glance" (section 1), "What the first suite found" (section 5.3), the decisions (section 10) and "Not decided here" (section 11).

**What it read.** This repository at `0a57c71f60` (2026-12-05), with CS-597's item and the owner's notes as the brief quotes them; `docs/decisions/2026-11-17-release-plan-and-parity.md` ("Trust and evals"); CS-596, CS-983, CS-1449, CS-1451, CS-1512, CS-1643, CS-1792, CS-1812, CS-1821 and CS-1825; `docs/design/cesium-runtime-shared-math.md`; `test/runtimeMathRecord.test.ts`, `test/math.parity.test.ts`, `test/ellipsoidHeight.test.ts` and `test/data/`; and the handbook's precision tab. No outside page was read for this note; where it names an outside tool or data set, what the tool does is common knowledge, and its license, maintenance and build are for the dependency review (section 8), which reads its sources.

**Marks:** _Built_ means it is in this change and runs. _Exists_ means the repository has it already. _Proposed_ means a follow-up in section 9. _Open_ means a decision for the owner in section 10.

## 1. At a glance

- **The bar.** The 1.x team must be able to check that 2.0 is right without trusting the agents that wrote it (the release plan, "Trust and evals"). So every accuracy or correctness claim names its bound, its unit, its domain, its reference and its basis, the test that measures it, and the run that measured it. A person audits a claim by reading one test and rerunning one command.
- **The first suite** (_Built_, section 5): 25 claims on the ellipsoid functions, WGS 84's radii and the east-north-up frame, in 2.0's TypeScript and in cesium-runtime's math crate (through its vector record, CS-1825), measured against exact real arithmetic in BigInt with no new dependency; property tests on round trips, symmetries and the frame's rigidity; a check of the reference itself against IEEE 754 and an outside 40-digit computation; a mutant per claim on engine or runtime code, shown to fail its check; and `node scripts/evidenceReport.mjs`, which writes the report. All 25 hold, and the report counts them by kind: 4 exact properties of the code, 2 exact checks of the reference, and 19 sampled bounds. A sampled bound is fitted on one seeded sample and checked on another that shares no input with it, so its check isn't the data it was set from; it is still evidence at those inputs, not a proof, and its statement says where it was checked. It runs in a few seconds in the `unit` project.
- **It found three weaknesses** that sampled agreement with 1.x could not (section 5.3): the latitude loses accuracy toward the poles, up to centimeters within centimeters of one; the foot of the normal sits micrometers off the surface; and on a triaxial body the east-north-up frame isn't orthonormal. 1.x has all three. Each is stated in its claim, and each has a proposed fix.
- **Priority for what comes next** (section 4): proved bounds on the core formulas (Gappa or FPTaylor), public conformance data (Karney's geodesic test set, PROJ's gie tests, EPSG), independent oracles for time and reference frames (SOFA through ERFA, IERS data), then fuzzing and model checking of the runtime's readers. Each new tool or data set goes through CS-1792's dependency review first (section 8).

## 2. Principles

1. **Precision and accuracy stay apart.** Agreement between two computations (2.0 and 1.x, 2.0 and the runtime) shows they are consistent, not right. The suite measures error against an exact or outside reference. And error against a formula's exact value is the computation's accuracy against its model: it says nothing about how well WGS 84 fits the Earth, or how good the inputs are. Each claim says which it is in its `limits`.
2. **A stated accuracy never claims more than its inputs support.** A bound measured on a sample is labeled _sampled_. It is fitted on one sample and checked on another that shares no input with it: the bound is at least one and a half times the largest error on the fit sample, rounded up, with that largest and the date in its basis note; the claim's test checks it on the check sample, and a second test in the same run checks the bound still meets the rule on the fit sample. Both samples are named in the claim (2.0's: seeds 597 and 5970; the runtime's record: its odd- and even-numbered lines), and the statement says where it was checked ("at the sampled inputs (seed 5970, 2,100 cases)"), so nothing that quotes it reads it as holding everywhere. The report counts sampled claims apart from the others. _Derived_ bounds carry their argument, _proved_ ones a tool's proof the test replays, and _exact_ properties hold with no tolerance at the inputs they name.
3. **Every check is shown failing.** A bound no plausible mistake could break is evidence of nothing, so each claim has a mutant: a realistic mistake, run through the same check, which must fail it (`test/evidence/mutants.test.ts`). The limit is stated too: a mistake smaller than the bound passes.
4. **The reference is checked before it is trusted.** The exact arithmetic is checked against results IEEE 754 fixes exactly, against identities, and against an independent computation in another language.
5. **Weaknesses are stated, not hidden.** A claim's domain is where the code is meant to work. When the code is weak there, the claim's unit or bound says so (the latitude's bound grows toward the poles), rather than the domain quietly leaving it out.
6. **Hermetic and cheap where it can be.** Seeded inputs, recorded data, no network. What needs a data set reads it from the setup store outside the repository, as `test/data/` does today, and what needs a tool runs where the tool is allowed (section 6).
7. **Independent review.** The suite's own claims are reviewed by someone who didn't write them, and a person can rerun any of them. Section 4.11 covers a measured defect rate from people reviewing a sample of merges.

## 3. What the 1.x team would find convincing: questions to ask, and the assumptions meanwhile

CS-597's done-when asks that the design start from what the 1.x team says would convince them, asked and recorded, not assumed. The executor can't ask them. These are the questions drafted for the owner to send, and the main session records the answers in the item (section 9, F11).

**The questions:**

1. Which parts of CesiumJS's math do you trust most and least today, and why? Which bugs in geodesy, transforms, time or picking have users reported?
2. To trust 2.0's math in place of 1.x's, what would you want to see: agreement with 1.x within a stated bound, error against an exact reference, agreement with an outside library (GeographicLib, PROJ, SOFA), or proofs?
3. Which outside references do you consider authoritative for geodesics, datum and projection transforms, Earth orientation, and ephemerides?
4. What accuracy do your users rely on, by field: surveying and engineering, aerospace, defense, construction, entertainment? Which stated numbers do they quote back to you?
5. Would a bound measured over a large seeded sample convince you if it is labeled as sampled, or do you want proved bounds for the core formulas?
6. 1.x has numerical weaknesses that users may depend on: the latitude near the poles, the scaling toward the center within about 2,000 km of it, the east-north-up frame on a triaxial body. Should 2.0 match 1.x there, or fix them and say so in the migration guide?
7. Most of 2.0 is written by coding agents with a person in the lead. What would you need to audit that: a sample of merged changes you review yourselves, mutation scores, a trust report per module? What sample size and what defect rate would you accept?
8. How would you like to read the evidence: a report per release, per module, a page in the handbook, or the raw runs?
9. Which test data from the community (bug reports, user data sets, other libraries' test suites) belongs in the conformance set?

**Assumptions until they answer** (each cheap to change):

- A. Agreement with 1.x isn't enough on its own; error against exact or outside references is the bar, and agreement with 1.x is reported beside it.
- B. Sampled bounds are acceptable when labeled, with proved bounds preferred for the core formulas (geodetic to Earth-fixed and back, local frames, projections). Whether sampled bounds may be published is the owner's (section 10, D2).
- C. 2.0 fixes numerical weaknesses rather than matching 1.x's, and says so, since nothing depends on 2.0 yet. The suite states each weakness until it is fixed.
- D. A Markdown report per run, kept with the release, is the unit of audit; the handbook shows a summary (CS-1874).

## 4. The kinds of evidence

Each kind: what it shows, how it is measured, where it runs, how it is shown, its cost and its state. They are listed in priority order for geospatial math, transforms and accuracy. Section 6 puts the "where" in one table.

### 4.1 High-precision ground truth

- **Shows:** each binary64 result's error against the exact value of its formula, in units in the last place or a stated physical unit, as CORE-MATH measures elementary functions.
- **How:** an exact reference evaluates the same formula at the same binary64 inputs. The first suite's reference is BigInt fixed point with 320 fractional bits (`test/evidence/exact.ts`), whose own error is below 2⁻³⁰⁰, about 2²⁰⁰ times smaller than what it measures. MPFR or Arb would add correctly rounded transcendental functions and interval enclosures, so the reference's own error is bounded by the library rather than argued; it would run where a native library is allowed, generating recorded reference files that the TypeScript tests read.
- **Where:** `unit` (the recorded or BigInt references), and a generator script for any MPFR or Arb reference, run by hand when its inputs change.
- **Shown:** the claim's measured largest error and its worst case, in hex, in the report.
- **Cost:** BigInt is about 0.5 milliseconds a case for the inverse; 2,100 cases take under a second. MPFR or Arb is a native dependency (section 8).
- **State:** _Built_ for the ellipsoid functions and the east-north-up frame. _Proposed_ for projections, geodesics and reference-frame transforms as they land (F5).

### 4.2 Rigorous error bounds

- **Shows:** a worst-case rounding error over a whole input domain, so a stated accuracy is a theorem, not a sample.
- **How:** Gappa or FPTaylor takes the formula, its operation order and the input ranges, and proves a bound on the accumulated rounding error; the test checks that the claim's bound is at least the proved one, and the proof file is checked in beside the claim. For geodetic to Earth-fixed the formula is short (a normal, a square root, a division), so it suits these tools. The inverse is an iteration with a stopping test, which they handle poorly: there the bound is proved for one Newton step and the stopping test argued (_derived_).
- **Where:** the tool runs where it is allowed (CI or by hand, section 8); the `unit` test checks the recorded proof's numbers against the claim.
- **Shown:** the claim's basis changes from _sampled_ to _proved_, and the report links the proof.
- **Cost:** an outside tool and its review; a few days of careful work per formula; the proofs are stable once written.
- **State:** _Proposed_ (F4), after D1.

### 4.3 Public conformance suites

- **Shows:** 2.0 gives the answers the field's references give, on data sets the field maintains: PROJ's gie tests for projections and datum transforms, the EPSG data set's validation examples, NGS and IERS test data for geodetic datums and Earth orientation, Karney's geodesic test set (GeographicLib) for geodesics and rhumb lines, and Khronos's 3D Tiles and glTF validators and sample sets for content.
- **How:** each data set is fetched into the setup store outside the repository (`npm run setup`), keeping its license and its own checksums, as PROJ's grids are today. A test in `test/data/` runs each case and measures the error in the case's own tolerance, recording a claim per suite: "N of M cases within the stated tolerance", with the misses listed.
- **Where:** `npm run test:data` (the data tests), so the merge train runs them when `packages/frames`, `packages/time` or `packages/crs` change, and the nightly run does every night.
- **Shown:** a claim per suite in the report, with the pass rate.
- **Cost:** each data set's license review and its store entry; the tests themselves are cheap.
- **State:** PROJ itself _Exists_ in the setup store (`test/data/proj.test.ts`). The conformance suites are _Proposed_ (F6), after D1.

### 4.4 Independent oracles

- **Shows:** agreement with an implementation nobody here wrote: 1.x pinned (`cesium-oracle`, `test/math.parity.test.ts`), GeographicLib, SOFA through ERFA, SPICE, Khronos's samples.
- **How:** run the same inputs through both and measure the difference. This shows consistency, not accuracy, unless the oracle states its own accuracy (GeographicLib's geodesics state theirs), so the claim says which.
- **Where:** `unit` for 1.x's math; `test/data/` where the oracle needs data.
- **Shown:** an agreement claim, labeled as agreement.
- **Cost:** low for 1.x (already pinned); a dependency review for the others.
- **State:** 1.x _Exists_ (`test/math.parity.test.ts`, within 10⁻¹² relative). The frames package has an ERFA port (`packages/frames/src/time/erfa/`), but no claim yet checks it against SOFA's own test values. _Proposed_ (F6).

### 4.5 Property tests on invariants

- **Shows:** properties meant to hold for every input, checked at a sample: round trips within their bound, mirror symmetries (equal as numbers), a local frame's rigidity on and off the polar axis, monotonicity.
- **How:** a seeded generator draws inputs with edge cases first (poles, the antimeridian, the equator, a step from each pole), checks the property at each, and names a failing case in hex so it reproduces. No library: `test/evidence/random.ts` (about 150 lines) is enough, and shrinking hasn't been needed.
- **Where:** `unit`; and the nightly lane with a fresh seed each night (F3), so the sample grows without slowing commits.
- **Shown:** a claim per property.
- **Cost:** cheap.
- **State:** _Built_ for round trips, symmetries and the frame, on and off the polar axis.

### 4.6 Fuzzing and model checking

- **Shows:** the runtime's readers don't crash, hang or read out of bounds on hostile input (cargo-fuzz), hold their invariants for every input up to a size (Kani), and Cesium IR's rewrite and folding rules are exact in binary64 (Z3, CS-1451).
- **How:** CS-1449's answer (A) allows all three in Cesium IR's CI, never in builds. CS-1792's answer makes every reader crate's fuzzing history part of its security review, and the readers run sandboxed in the browser.
- **Where:** CI only, nightly Rust for cargo-fuzz, with the corpus and any crash kept as regression fixtures.
- **Shown:** a claim per target: hours fuzzed, corpus size, crashes found and fixed; a proof per Kani harness.
- **Cost:** CI time; the corpus's storage.
- **State:** Z3 for Cesium IR is _Proposed_ already (CS-1451). Fuzzing and Kani for the source readers are _Proposed_ (F7), under CS-1449 for Cesium IR and D1 for the readers. Using Z3 outside Cesium IR is D1's.

### 4.7 Test strength

- **Shows:** the tests would catch a mistake: a mutation score beside coverage.
- **How:** for each claim, a hand-written mutant run through the claim's own check (_Built_). For the code at large, a mutation tool (Stryker for TypeScript, cargo-mutants for the runtime) mutates the source and counts the mutants some test catches, per module.
- **Where:** the claims' mutants in `unit`; a mutation tool in the nightly lane on the modules a day's merges touched, since a full run is slow.
- **Shown:** each claim's caught mutants in the report; a mutation score per module in the trust report (4.11).
- **Cost:** hand mutants are cheap; a mutation tool costs hours of CPU a run and a dependency review.
- **State:** _Built_ for the claims; the mutation tool is _Proposed_ (F8), after D1.

### 4.8 Rendering parity

- **Shows:** a scene draws as the design says and doesn't regress: the Lab's parity suites against the last accepted run, with the design's thresholds.
- **Where:** Lab, under the `gpu` lock.
- **Shown:** a verdict per suite (CS-983), which the report can carry as a claim per suite.
- **Cost:** the Lab's runs already cost GPU time under the `gpu` lock, and a waiting run holds up other work while Dyno waits for quiet. Joining their verdicts to the report is a small script change (F9), with no new runs.
- **State:** _Exists_ in part; verdicts are CS-983's. Joining them to the report is F9.

### 4.9 Cross-build and cross-implementation agreement

- **Shows:** the runtime's math gives the same bits on every target (arm64, wasm32, x86_64), and 2.0's TypeScript agrees with it.
- **How:** the vector records (`cesium-runtime/crates/math/vectors/`), checked by `scripts/math-vectors.mjs` for WebAssembly, by `test/runtimeMathRecord.test.ts` for 2.0, and by CS-1812 for x86_64. This is agreement, so the evidence suite measures each side's error against the exact value too (the `runtime.*` claims).
- **Cost:** low where it runs today: the records are small text files, and the checks take seconds. Each new target needs a machine or CI runner of that kind (x86_64 is CS-1812's).
- **State:** _Exists_ (CS-1643, CS-1825); x86_64 is CS-1812's.

### 4.10 Adversarial checks

- **Shows:** the engine survives what the world does to it: hostile files, network faults, GPU device loss, long soaks.
- **How:** the trust boundary's limits and capability walk (CS-1512, `test/trustBoundary.test.ts`), the hostile-input tests, the fault-injecting network tests and the device-loss bench tests exist. Soak runs belong to Dyno.
- **Shown:** today in their own tests; a claim per check in the report as they're joined (F9).
- **Cost:** the checks exist; joining them is F9's script change. Soak runs cost machine time under Dyno's `benchmark` lock, which drains other work, so they belong in the quiet hours.
- **State:** _Exists_ in part.

### 4.11 Provenance, audit and the trust report

- **Shows:** where each change came from and how it was checked, and a measured defect rate.
- **How:** each merge already carries trailers (`Work-Item`, `Dispatch`, `Agent-Role`, `Agent-Model`, `Agent-Effort`). A trust report per module and per release rolls up: the merges and who reviewed each, the claims and their verdicts, the mutation score, and the result of Cesium engineers reviewing a random sample of merged changes. The sample's findings give the process a defect rate with a confidence interval.
- **Where:** a script over the git history and the latest evidence report, run per release.
- **Shown:** the release's trust report, with the evidence report it cites.
- **Cost:** the roll-up is a script over the git history and the latest report, cheap to run. The sample review costs Cesium engineers' time, and its size sets what it can show: if n merges sampled at random are reviewed and none is found defective, the defect rate is below 3 ÷ n at 95% confidence (60 reviews for 5%, 300 for 1%); finding defects narrows it less. The 1.x team chooses the rate they need (section 3, question 7), which fixes n.
- **State:** _Proposed_ (F10). The sample review needs the 1.x team (section 3, question 7).

### 4.12 Migration

- **Shows:** a 1.x app moved with the migration kit behaves as it did: the Sandcastle corpus's pass rate under the parity harness (CS-622, CS-628).
- **Cost:** the kit and the harness are CS-622's and CS-628's; the corpus runs render, so each run costs GPU time under the `gpu` lock. Recording the pass rate as a claim is a small change to the report.
- **State:** _Exists_ as plans; the pass rate becomes a claim in the report when the kit runs.

### 4.13 Outside validation at release candidate

- **Shows:** users of extensions such as `AGI_articulations`, GPM and the legacy glTF formats confirm 2.0 works with their own data.
- **Cost:** the users' time and their consent to record a result; for the engine, only recording the result as a claim or a count.
- **State:** part of the release-candidate process (the release plan); recorded as claims with the user's consent, or as a count.

## 5. The first suite (built with this note)

### 5.1 What it holds

`test/evidence/` (its README says how to read and extend it) and the claims in `test/registry/evidence/claims/CS-597.ts`:

- **`core.*`, eight sampled claims:** 2.0's `cartographicToCartesian`, the two surface normals, `cartesianToCartographic`'s latitude, longitude and height, `scaleToGeodeticSurface` and `eastNorthUpToFixedFrame`'s rotation, each against exact arithmetic on WGS 84, the Moon's sphere and a triaxial test body, from 11 km below the surface to 40,000 km above it (10 km below to 10,000 km above on the Moon). Each bound is fitted on seed 597 (990 geodetic cases and 1,980 Earth-fixed points) and checked on seed 5970 (1,110 cases, with the 120 fixed edge cases, and 2,100 points); the two share no input, and a test says so. A quarter of each lies from 2⁻³⁰ to 2⁻⁵ radians of a pole.
- **`core.wgs84.radii`:** `Ellipsoid.WGS84`'s radii against WGS 84's defining a = 6,378,137 m and 1/f = 298.257223563, written into the test rather than read from the code, so a wrong constant fails it even though every other claim's reference takes its radii from the code.
- **`runtime.*`, eight sampled claims:** the same quantities for cesium-runtime's math crate, measured on its recorded outputs (1,812 vectors), with the same bounds. The record's inputs are the runtime's own, so there is no seed to choose: each bound is fitted on the record's odd-numbered lines and checked on its even-numbered ones, halves that are disjoint by line, not by input (18 of 1,794 distinct inputs repeat across halves). No Rust is needed to run them.
- **Six property claims:** both round trips and the frame's rigidity (sampled, fitted and checked as above), both mirror symmetries (exact, equal as numbers: a zero's sign can differ), and the frame on the polar axis, where it takes a special case (exact, at 180 fixed points).
- **Two claims on the reference:** its square root and rounding match IEEE 754 bit for bit at 2,000 inputs, and its heights match a 40-digit computation in Python's decimal module bit for bit, given the same decimal inputs.
- **A mutant per claim on engine or runtime code:** 24 mutants, each a realistic mistake, each failing its claim's check. Most are far past their bounds (the runtime's float32 roundings, about 2²⁹ times), which shows a check isn't vacuous and nothing about how fine it is; one moves the runtime's recorded coordinates 8 units in the last place to show the position check resolves a few units. A mistake smaller than a bound passes it, and the foot's bound (5 micrometers) is loose enough that a few units in the last place pass it.
- **The report:** `node scripts/evidenceReport.mjs` runs the folder once with Vitest's JSON reporter, joins each claim with what its test recorded, and writes `<run ID>.md` and `.json` to `~/.cesium-bench/evidence`.

### 5.2 Where it runs and what it costs

The suite is in the `unit` project, hermetic, and takes a few seconds, so the affected-tests gate runs it when the math, a claim or the runtime's record changes (`test/registry/affected/inputs/CS-597.ts`), and every merge train runs it. The report is run by hand today; F3 puts it in the nightly lane and in Dyno's results store.

### 5.3 What the first suite found

Each is stated in its claim; none is fixed here.

1. **Latitude near the poles.** `cartesianToCartographic` takes the latitude as the arcsine of the normal's z, whose condition grows as 1 ÷ cos φ. Its claim's bound is about 11 nanometers on the ground at the equator and 0.65 micrometers at 89°. Within about 2⁻²⁶·⁵ radians of a pole (about 7 centimeters on Earth), z rounds to 1 and the latitude snaps to ±90°, so the error there is at most the distance to the pole. Seed 597's sample has 746 points from 2⁻³⁰ to 2⁻⁵ radians of a pole: on 2026-12-05 the largest ground error there was about 8.7 centimeters, at about 9 centimeters from the pole. The arctangent of z over the length of (x, y) doesn't have the weakness. 1.x and the runtime compute it the same way. The claim's unit grows with 1 ÷ cos φ so the claim holds and says so (F1).
2. **The foot of the normal.** `scaleToGeodeticSurface` stops Newton's loop on a test of the step before it without applying that step (1.x's algorithm), so the foot sits up to about 3 micrometers off the surface (its claim's bound is 5). `cartesianToCartographic` corrects the height for it (CS-1825), and the latitude's bound absorbs it, but the foot itself is a thousand times less accurate than the other functions (F1).
3. **The east-north-up frame on a triaxial body.** East is (−y, x, 0) normalized, which is perpendicular to the normal only when the first two radii are equal. On the triaxial test body, east and up were 0.07° from perpendicular. 1.x is the same. The frame claim covers bodies with equal first two radii, and says why (F2).

The held-out check found one more thing: the margin of one and a half isn't always enough. At the check sample, 2.0's latitude reached 7.99 units against a fit of 4.49 (1.8 times), and the runtime's longitude 4.20 against 2.23 (1.9 times). Both claims hold because their bounds are looser than the rule asks (each shares the other implementation's bound), and both say so; a bound set at the rule's minimum would have failed its check. `core.roundTrip.geodetic` has the least headroom: 3.50 of 5 at the check seed, and 4.00 at one of four further seeds probed. A fresh seed each night (F3) will show whether any bound needs refitting on a larger sample.

Two smaller things the suite turned up:

- Within about 2,000 km of Earth's center (Σ(pᵢ/rᵢ)² below 0.1), both 2.0 and the runtime scale a point toward the center rather than along the normal, as 1.x does. The record holds points there with heights 5,400 km down whose latitudes aren't geodetic. No claim covers that region, and the claims say so.
- `test/ellipsoidHeight.test.ts` says its reference heights come "from the point's double coordinates". They come from the coordinates' decimal text, which differs by up to half a unit in the last place (0.47 nanometers); the reference reproduces them bit for bit from the text, and differs by 0.04 to 0.44 nanometers from the binary64 values. The test's 10-nanometer tolerance is unaffected; its comment needs a fix (F1).

## 6. Where each runs

| Where | What runs | When |
| --- | --- | --- |
| `unit` (affected-tests gate and trains) | The evidence suite: exact references, recorded references, properties, mutants (_Built_) | When the math, a claim or a record changes; every train |
| `test:data` | Conformance suites from the setup store (F6) | Trains that change frames, time or crs; nightly |
| Nightly lane | The report with fresh seeds; the mutation tool on the day's modules (F3, F8) | Every night |
| CI | cargo-fuzz, Kani, Z3 (CS-1449; F7) | Per change to the runtime's readers or Cesium IR |
| Lab | Rendering parity verdicts (CS-983) | Rendering changes, under the `gpu` lock |
| Dyno | The report as a run in the results store (F3); soak runs | On demand and nightly |
| Release | The evidence report and the trust report, kept with the release (F10) | Each alpha, beta and release candidate |

## 7. How a reader sees it, and what the handbook tab needs

The report (section 5.1) is the auditable form: per claim, the statement, subject, bound and unit, measured value and worst case in hex, domain, reference, basis and its note, limits, the test and its full name, the mutants caught, and the run (commit, uncommitted files, date, Node and V8, platform, Vitest).

The handbook's evidence tab is CS-1874's. What it needs from this suite:

- The claims as data: `test/registry/evidence/claims/` (load with `loadClaims`, `test/registry/evidence/index.ts`), so the tab is generated, as the API map is, and can't drift from the tests.
- The latest report's JSON (`<run ID>.json`), for the measured values and verdicts, with its run ID and commit shown beside them. Where the tab reads it from (Dyno's results store, F3) is that item's call.
- The basis labels (sampled, derived, proved, exact) explained once, and the precision-versus-accuracy distinction from the precision tab. A sampled claim's statement already says where it was checked ("at the sampled inputs (seed 5970, 2,100 cases)"); the tab keeps that wording and counts sampled claims apart from exact and proved ones, as the report does (`summarize`, `test/evidence/report.ts`).
- The weaknesses in section 5.3, in plain words, while they stand.

## 8. Tools and data as dependencies

Each is a new dependency or outside data set, so each goes through CS-1792's review before it is added: maintenance and advisories, unsafe code, fuzzing history, license, and its build where it runs. None is added here, and no manifest changes.

| Tool or data | What it would add | Where it would run |
| --- | --- | --- |
| MPFR or Arb (FLINT) | Correctly rounded and interval references for every function, so the reference's error is the library's bound, not an argument | A generator script by hand, writing recorded files the tests read |
| Gappa or FPTaylor | Proved worst-case rounding bounds for the core formulas | CI or by hand; proof files checked in, the test checks their numbers |
| Kani | Bounded model checking of the runtime's readers and math invariants | CI only (CS-1449's answer covers Cesium IR) |
| cargo-fuzz | Fuzzing the runtime's readers, with a kept corpus | CI only, nightly Rust (CS-1449 for Cesium IR) |
| Z3 | Proofs of algebraic rules outside Cesium IR (for example, the styling language's folding) | CI only |
| PROJ's gie tests | PROJ's own conformance cases for projections and datum transforms | `test:data`, from the setup store |
| EPSG data set | The registry's validation examples for each operation | `test:data`, from the setup store; its terms of use apply |
| Karney's geodesic test set | A large set of geodesics with accurate answers, for geodesics and rhumb lines | `test:data`, from the setup store |
| NGS and IERS test data | Datum and Earth-orientation cases | `test:data`, from the setup store |
| SOFA's test values (through ERFA) | Time scales and Earth rotation against the IAU's reference | `unit` if small and its license allows a fixture; else `test:data` |
| A mutation tool (Stryker, cargo-mutants) | A mutation score per module | The nightly lane |

The 3D Tiles validator is already a test dependency by CS-1792's answer, and PROJ is already in the setup store.

## 9. Follow-up work

For the main session to file (kind, project, title, needs):

- **F1** work, CS-1648: "Latitude by arctangent and a converged foot in cartesianToCartographic and scaleToGeodeticSurface, in 2.0 and the runtime's math crate, with the record rewritten and the evidence claims tightened" (needs CS-597). Also fixes `test/ellipsoidHeight.test.ts`'s comment.
- **F2** work, CS-1648: "East-north-up on a triaxial body: east perpendicular to the normal, in 2.0 and the runtime" (needs CS-597).
- **F3** work, CS-596: "The evidence report as a Dyno run in the results store, and in the nightly lane with a fresh seed each night" (needs CS-597).
- **F4** work, CS-596: "Proved rounding bounds for geodetic to Earth-fixed, its normal and the east-north-up frame (Gappa or FPTaylor)" (needs CS-597 and D1).
- **F5** work, CS-596: "Evidence claims for projections, geodesics and rhumb lines, and reference-frame transforms, against exact references" (needs CS-597; each part as its feature lands).
- **F6** work, CS-596: "Conformance suites in the setup store: Karney's geodesic test set, PROJ's gie tests, EPSG's examples, SOFA's test values" (needs D1).
- **F7** work, CS-10: "Fuzzing and model checking for the runtime's source readers (cargo-fuzz, Kani)" (needs D1; CS-1449 already covers Cesium IR).
- **F8** work, CS-596: "A mutation score per module in the nightly lane" (needs D1).
- **F9** work, CS-596: "The report carries the Lab's parity verdicts and the adversarial checks as claims" (needs CS-983).
- **F10** work, CS-596: "A trust report per module and per release: provenance from the trailers, claims, mutation scores and the review sample" (needs CS-597 and F11).
- **F11** external, CS-596: "The 1.x team's answers to the evidence questions (section 3), sent by the owner" (waiting on the 1.x team).

## 10. Decisions for the owner

- **D1. Which evidence tools and data sets go to CS-1792's review first?** Options: (A) Karney's geodesic test set, PROJ's gie tests and FPTaylor first, since they cover the core geospatial math with the least new code; (B) all of section 8 at once; (C) none until the 1.x team answers. Recommended: A.
- **D2. May a sampled bound be published as a stated accuracy?** Options: (A) yes, labeled sampled, with the sample and the measured largest, in the handbook and release reports; (B) only derived and proved bounds are published, sampled ones stay in the report; (C) sampled bounds are published only beside a proved one. Recommended: A, moving each to proved as F4 lands.

## 11. Not decided here

- The handbook tab's content (CS-1874).
- Adding any new tool or data set (each goes through CS-1792's review).
- Whether the weaknesses in section 5.3 are fixed, and how (F1, F2).
- Whether the evidence report gates a release, and at what verdicts.
- The 1.x team's answers, and any change to this design they bring.
