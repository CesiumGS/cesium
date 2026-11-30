---
id: CS-17
title: The transform graph
kind: project
state: planned
created: 2026-11-13
owner: owner
plan: docs/superpowers/plans/2026-11-12-transform-graph.md
---

## Summary

**Status (2026-11-13):** the plan's tasks 1 to 8 and 13 have landed. Task 9's IR growth went into what is now the route compiler's private IR (its per-family fixes stay here). Open: tasks 10 and 11, task 12's fixes 3 and 5 (fix 4 deferred by the owner), fix 8's remaining increments, and two investigations under the ×10 warp (the α 1 runaway, the cliff bands). Occlusion work for warped scenes runs on its own branches and sessions and isn't itemized here.

The design is `docs/design/transform-graph.md`.

## Note (2026-11-29, the WGSL restructure)

The WGSL restructure (CS-1458, docs/design/wgsl-input.md §12) re-homed the route compiler's items here from CS-10, since the route compiler keeps its private TypeScript IR (CS-1535 C): CS-571, CS-790, CS-791, CS-941, CS-1058, CS-1078, CS-1128, CS-1197 to CS-1201, CS-1235 to CS-1238, CS-1273, CS-1274 and CS-1341.
