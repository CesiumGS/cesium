---
id: CS-1662
title: "The tile-tree kit in cesium-runtime: selection, eviction, LOD transitions and occlusion for 3D Tiles and the globe, and Globe stops extending Tileset3D"
kind: work
state: planned
created: 2026-11-29
project: CS-1648
needs: [CS-1649, CS-1843, CS-1833, CS-1839]
---

## Done when

- As CS-1649's design decides: tile selection for 3D Tiles and the globe runs in cesium-runtime, with what the design keeps in the engine (for example geomorphs and curvilinear maps in the vertex stage).
- The parts CS-554 had for a TypeScript kit are covered: budgeted selection, stepwise refinement, touch order, eviction, LOD transitions, occlusion and casters. 3D Tiles and the globe both use it, and `Globe` stops extending `Tileset3D`.
- The tiles parity suites (`dyno lab`) match the previous commit, and a Dyno measurement of selection and loading shows no regression, with run IDs cited.

## Notes

The owner, 2026-11-30, chose "Split it" for CS-554: cesium-runtime is Rust, so a TypeScript tile-tree kit built now would be rewritten when tile selection moves into the runtime (CS-1651). This item takes the tile-tree kit from CS-554, which keeps the seam half.

Not decided here: what moves into the runtime and the seam to it (CS-1649), or the relationship with Cesium Native (CS-1457).

No longer needs CS-554 (2026-11-30): the owner said CS-554's rest waits for this item, so CS-554 needs it instead.

## Note (2026-12-05, selection algorithms)

The owner, 2026-12-05: "and the rest of the budgeted selection algorithm implementation, the 1.x style selection algorithm for parity, any other selection algos we want to try (should be selectable and configurable through the runtime)". So the selection that moves into the runtime covers:

- **`Budgeted`, complete:** today's policy (`packages/core/src/streaming/Budgeted.ts`, the globe's `GlobeBudgeted.ts`) and the parts of `docs/design/tile-selection-and-memory.md` not built yet.
- **`Stepwise`, for parity:** 1.x's default base traversal as reproduced in `packages/core/src/streaming/Stepwise.ts`, for fair comparisons and selection parity tests against 1.x.
- **Other algorithms to try:** room for new policies beside them.
- **Selectable and configurable through the runtime:** selection is a policy interface in cesium-runtime. A host picks a policy per tileset or source and sets its options (its screen-space error target, budgets, prediction, view weights) through the runtime's interface, and Dyno compares policies on the same scenes.

## Note (2026-12-05, CS-1649's design)

Kept as one item, the parent of the design's build items 4, 5 and 7 and selection's half of item 12 (section 11.1), not split:

- **Item 4:** `Stepwise` in the session, the globe's included: tile for tile with today's TypeScript `Stepwise`, and L1 at 99% or more against 1.x. It also needs CS-1841's metrics.
- **Item 5:** `Budgeted` as built in the session, the globe's included: L1′ and the suite's tile scenes within Dyno's noise band of today's TypeScript `Budgeted`, with run IDs.
- **Item 7:** terrain in the pipeline: quantized mesh and heightmaps into decoded tiles with skirts, `layer.json` availability in the tile table, upsampling as a decode job; `Globe` stops extending `Tileset3D`. It also needs CS-1844 (the payload decoders) and CS-1319 (the height-grid job).
- **Selection's half of item 12:** today's TypeScript selection gives way, per policy, once items 4, 5 and 7 show no regression in Dyno; `streaming/`'s policies go. CS-1849 holds the decoders' half.

The order is CS-1839's answer ("A: Stepwise first"): `Stepwise`, then `Budgeted` as built; `Budgeted`'s designed parts are built in the runtime only (CS-1845, CS-1847 and the retargeted CS-317 to CS-320).

Needs CS-1843 (the session), CS-1833 (where the state lives, answered A) and CS-1839 (the order, answered A). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, sections 11.1 and 11.2.
