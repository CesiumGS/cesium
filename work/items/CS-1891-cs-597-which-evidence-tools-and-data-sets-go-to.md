---
id: CS-1891
title: "CS-597: which evidence tools and data sets go to CS-1792's dependency review first"
kind: decision
state: done
created: 2026-12-05
project: CS-596
decider: owner
answer: "A: Karney, PROJ gie, FPTaylor (Recommended): Karney's geodesic test set, PROJ's gie tests and FPTaylor go to CS-1792's review first; the rest follow as the suite grows"
answered_at: 2026-12-05T16:48:04Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-597's evidence suite names tools and data sets that would make its claims stronger, each a new dependency or data source that CS-1792's review must clear first. Which go to that review first? The candidates: MPFR or Arb (FLINT), Gappa or FPTaylor, Kani, cargo-fuzz, Z3, PROJ's gie tests, the EPSG data set, Karney's geodesic test set, NGS and IERS test data, SOFA's test values (through ERFA), and a mutation tool (Stryker or cargo-mutants).

CS-597 (the evals design, docs/design/evidence-suite.md, with the first runnable suite in test/evidence/) is green after review. It added no manifest change and downloads nothing; data sets would live in the setup store outside the repository with their own licenses. Today's suite holds 25 claims (4 exact, 2 on the reference, 19 sampled) with mutants shown caught.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Karney's set, PROJ's gie tests and FPTaylor first: Three reviews: two public conformance data sets for geodesics and projections, and one error-bound tool for the core formulas; the rest follow as the suite grows.
- B. B. All at once: CS-1792 reviews every listed tool and data set now.
- C. C. None until the 1.x team answers: The suite stays on its own reference and sampled checks until F11 records what the 1.x team would find convincing.

Recommended: A. Karney's set, PROJ's gie tests and FPTaylor first. They cover the geodesy and transform claims users rely on most, with the fewest new dependencies.

If unanswered by 2026-12-08T12:00:00Z: C. None until the 1.x team answers.

## Answer

The owner chose A through the question tool on 2026-12-05.
