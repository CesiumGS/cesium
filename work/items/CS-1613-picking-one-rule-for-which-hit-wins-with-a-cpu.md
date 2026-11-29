---
id: CS-1613
title: "Picking: one rule for which hit wins, with a CPU geometry backend"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1606, CS-1611]
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 7, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- GPU picks, rays, snapping and measurement answer "which hit wins" through one rule, with a CPU geometry backend for refinement and headless use.

## Notes

- Rays' lowest-slot rule, and the shared rule, without a promise of the same ties.
- Ties break by stable ID instead of slot.
- Selections and styles go through stable-ID sets bound on the GPU.
- Snapping and measurement go through the service.
