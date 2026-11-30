---
id: CS-859
title: "The engine starts fast: pipelines compile in one round and optional subsystems load lazily"
kind: milestone
state: planned
created: 2026-11-21
project: CS-389
outcome: A default view starts without waiting on three compile rounds or loading optional subsystems it doesn't use, measured by Dyno's cold-start run.
constraints: [CS-764 c?, CS-765 c?, CS-1433 c?]
---

## Done when

To shape: clauses (c1, c2…) and the independent check.

## Notes

From the owner's review of the Health view's exceptions, 2026-11-21: CS-764 and CS-765 are performance work for alpha.1, measured by Dyno (CS-856), with no merge gate. CS-794 (the route compiler's IR, then Cesium IR, loads lazily) went to CS-417.

## Note (2026-11-25, CS-1433)

CS-1433 (cesium-runtime loads during Engine.create) joined, through the owner's CS-1432. It replaces CS-794's lazy-IR rule with a time-to-first-frame measurement.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): the shader module's first load joins CS-1433's measurement.
