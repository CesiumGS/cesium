---
id: CS-597
title: "The evals design: what evidence the 1.x team needs, and how each piece is checked"
kind: work
state: planned
created: 2026-11-17
project: CS-596
---

## Done when

- A reviewed design names each kind of evidence (oracles, test strength, adversarial checks, accuracy, provenance, audit, migration), how it's measured, where it runs and how it's shown.
- It starts from what the 1.x team says would convince them, asked and recorded, not assumed.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

## Note (2026-12-05, widened)

The owner asked: "z3 sounds cool, are we using it in other places? worth a handbook mention too? what other types of formal proof type things might be helpful for us to help build trust in users of these libraries that they are correct? especially around geospatial stuff, transforms, accuracy, that sort of thing? the cesiumjs user community trusts cesium to get this math right, what can we do to assist in maintaining that trust during this rewrite and the AI upheaval in software development pratice? (like us agentically developing this whole thing right now)". Offered six kinds of evidence, the owner chose "Widen CS-597 + handbook tab". So the design also covers, prioritized for geospatial math, transforms and accuracy:

1. **High-precision ground truth:** reference answers computed with MPFR or Arb, and every float64 result's error measured in units in the last place, as CORE-MATH does.
2. **Rigorous error bounds:** worst-case rounding error proved for core formulas (geodetic to ECEF and back, local frames, projections) with Gappa or FPTaylor, so a stated accuracy is a theorem, not a test sample.
3. **Public conformance suites:** PROJ's gie tests, the EPSG validation set, NGS and IERS test data, Karney's geodesic test set, the 3D Tiles and glTF validators.
4. **Property tests on invariants:** round trips within their bound, symmetry, monotonicity.
5. **Model checking and fuzzing** on cesium-runtime's readers (Kani, cargo-fuzz, under CS-1449's answer), and Z3 where rules are algebraic (CS-1451).
6. **Evidence for agentic development:** every accuracy or correctness claim cites its test and run ID; tests are shown failing to a mutation; reviews are independent; each release has an evidence report a person can audit.

It starts from what the 1.x team and community would find convincing, asked and recorded. Each new tool is reviewed as a dependency (CS-1792). The handbook tab is CS-1874.

## Note (2026-12-05, start now)

The owner, 2026-12-05: "for this trust stuff, let's start that design now, since it would be helpful to have that suite available for testing and extending as we continue development instead of trying to attach it all at the end". So it runs next, and its design ends with a first runnable evidence suite that later work extends as it lands, rather than evidence attached at the end.
