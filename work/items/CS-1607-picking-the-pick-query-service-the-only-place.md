---
id: CS-1607
title: "Picking: the pick query service, the only place that settles a pick"
kind: work
state: done
created: 2026-11-29
project: CS-191
needs: [CS-1606]
claimed_by: orch-11-CS-1607
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 2, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The pick query service is the only place that settles a pick; nothing else settles one.
- CS-1442 closes when this step lands, with step 1's test.

## Notes

- It follows CS-1469's contract that every public asynchronous call settles; CS-1469's pick part folds in here (CS-1497 A).
- WebGL 2's resolvers (`webgl2/device.ts:201-203`) settle "unsupported" through the service (CS-1574).
- The interim sink, and failed maps through `destroyGpu`.
- No Engine import of picks.
- "pick" in `EngineErrorKind` (CS-1542).
- The seam test is scoped to pick readbacks.
- Started at once after step 1, as a pause exception the owner approved on 2026-11-29. In alpha.1 through CS-1442.
