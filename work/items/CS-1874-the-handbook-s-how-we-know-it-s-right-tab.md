---
id: CS-1874
title: "The handbook's \"How we know it's right\" tab, generated from the evidence: each claim, its method, its test and its run"
kind: work
state: planned
created: 2026-12-05
project: CS-18
needs: [CS-597]
---

> **Source:** the owner, 2026-12-05 ("Widen CS-597 + handbook tab"), asking how 2.0 keeps the CesiumJS community's trust that its math is right, during the rewrite and agentic development.

## Done when

- A handbook tab, "How we know it's right", lists each correctness and accuracy claim the engine makes (geospatial math, transforms, time, measurement, styling), with the method behind it (oracle, error bound, conformance suite, property test, model check, mutation score), the test that checks it, and the latest run.
- It's generated from the evidence CS-597's design defines, so it can't drift from the tests, and links go through `docsHref`.
- **Beyond 1.x's trust** (the owner, 2026-12-05: "how 2.0s trust methods go above and beyond 1.x's trust (which i think is largely based on history and it being useful over 15+ years)"): a section says, respectfully and with sources, what 1.x's trust rests on (its long use in production, its users' reports, its tests) and what 2.0 adds on top of a track record it doesn't have yet: proven error bounds, measured error against high-precision ground truth, public conformance suites, mutation-checked tests, and an audit trail per claim.
- It says plainly what isn't proven yet, and "can't tell" where that's the honest answer.
- The tab's "checked" date and status follow `handbook/DESIGN.md`.
