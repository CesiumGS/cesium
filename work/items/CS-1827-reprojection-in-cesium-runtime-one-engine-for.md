---
id: CS-1827
title: "Reprojection in cesium-runtime, one engine for every viewer: proj4rs plus closed forms for the 3D cases, called in batches by 2.0's @cesium/crs, tested against PROJ"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1823, CS-1825, CS-882]
---

> **Source:** CS-1783's design, `docs/design/cesium-runtime-shared-math.md`, section 12, with the owner's answers on 2026-12-05.

## Done when

- The projection math lives once, in cesium-runtime: proj4rs (after CS-1792's review) plus closed forms for geocentric and ellipsoidal heights (CS-1823).
- 2.0's @cesium/crs calls it in batches for every operation that needs no grid; EPSG lookups and grid-based datum shifts stay with PROJ behind CS-882's seam, and the runtime takes the resolved definition from the host.
- A corpus test compares the runtime's results with PROJ's and states any difference; Dyno measures the batched calls against today's path.
