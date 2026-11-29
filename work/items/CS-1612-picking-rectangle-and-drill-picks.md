---
id: CS-1612
title: "Picking: rectangle and drill picks"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1610, CS-1611]
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 6, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- Rectangle and drill picks are batch variants of the same request. CS-669 closes with this step.

## Notes

- Surface rerun and changeset.
- Non-empty hits carry pixels in CSS pixels.
- An empty rectangle answers "nothing", with a bound.
- A rectangle partly outside the view is clipped, or settles "outside".
- One sample per CSS pixel.
- Rectangle targets per pick, through `destroyGpu`.
- A rectangle's ties follow raster order.
