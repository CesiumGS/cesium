---
id: CS-1826
title: "Geodesics and rhumb lines in cesium-runtime's math crate: Karney by default and Vincenty selectable for 1.x parity, with CS-1792's review of any crate"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1822, CS-1825]
---

> **Source:** CS-1783's design, `docs/design/cesium-runtime-shared-math.md`, section 12, with the owner's answers on 2026-12-05.

## Done when

- Geodesics and rhumb lines in the math crate: Karney's method by default, Vincenty's selectable per source or call for exact 1.x parity (CS-1822).
- Any crate used (geographiclib-rs) has CS-1792's security review recorded here first; otherwise a port.
- Tests check Karney against GeographicLib's results and Vincenty against 1.x's, and state where the two differ (near antipodal points).
