---
id: CS-668
title: 1.x's data formats load as modules
kind: milestone
state: planned
created: 2026-11-17
project: CS-191
outcome: CZML, KML, GPX, GeoJSON, other 3D Tiles servers, PostGIS, GeoParquet, voxels, point clouds and splats load through the content-source seam, and providers plug in through one interface.
constraints: [CS-660 c?, CS-662 c?, CS-663 c?, CS-664 c?, CS-666 c?, CS-279 c?, CS-991 c?, CS-992 c?, CS-1388 c?, CS-1807 c?, CS-1808 c?, CS-1809 c?, CS-1790 c?, CS-1335 c?, CS-1319 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

From the owner's release planning on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`). Release: beta.1. Its items are constraints marked `c?` until shaping links each to a clause.

On 2026-11-24, CS-991 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-24, CS-992)

CS-992 (Dyno loads an outside module and benchmarks it as it does the built-in sources) moved here from CS-484 at the owner's word, beside CS-991, the outside-module path it benchmarks.

## Note (2026-11-25)

CS-1388 (point clouds and splats take surface projections) joined: the owner answered CS-654's Q3 "before beta.1", and it needs CS-276 and CS-277, which are here.

CS-276, CS-277, CS-339, CS-658, CS-659, CS-661 moved to CS-1639 (alpha.1) on 2026-11-29, from the owner's answer to CS-1258, so each item has one milestone and no release crossing.

CS-1626 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

CS-1626 (one request path) moved to CS-560 on 2026-11-29: alpha.1 needs it through CS-1565 and CS-1618.
