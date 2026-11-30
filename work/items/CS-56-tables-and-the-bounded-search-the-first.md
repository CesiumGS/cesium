---
id: CS-56
title: Tables and the bounded search, the first extensions, with the residual's row window
kind: work
state: done
created: 2026-11-13
project: CS-17
needs: [CS-53, CS-54]
claimed_by: orch-11-CS-56
touches: [packages/core/src/ir/**, packages/core/src/transform/**, packages/core/src/transforms/**, packages/core/src/georeference/flatten.ts, packages/core/src/scene/world/routeBridge.ts, packages/core/src/scene/world/routes.ts, handbook/src/tabs/transformGraph.tsx]
---

Tables and the bounded search, the first extensions, with the residual's row window. Needs CS-53 and CS-54.

## Done when

- The 39-line road compiles to the same program as a 3-element alignment: same equations and same shader, with only table data differing.
- The road's per-draw floats are at most what a window covering the largest draw needs. The test writes the window rule down.
- The corridor baseline holds on the compiled route: map within 10⁻⁸ m, Jacobian within 10⁻⁹, float32 change under 0.1 mm, offsets to ±1.5 km.
- Lattices and flattens of one kind share a pipeline (a fake-GPU count test).

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

The fifth done-when (the plan-and-profile scene's first warped draw no longer held by the corridor's compile, with no "compiling" chip) moved to CS-1233 (the chief of staff, 2026-11-29): it needs the engine to choose a table's row window from its draws.
