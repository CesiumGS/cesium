---
id: CS-1611
title: "Picking: the host API under one rule for what an answer holds"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1607, CS-1610, CS-1518]
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 5, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The host API follows one rule: an answer holds only plain values, and every engine object crosses as a generation-tagged page-side handle; no pair reaches host code (CS-1593's note). The exact fields of `PickHit` and `ContentPoint` are settled here.
- A structured-clone test passes through a curvilinear map under a frames Frame root.

## Notes

- Fields from `PickResult` (`scene/View.ts:101-137`) and `CorePick` (`scene/pick.ts:69-145`), with domain's primitive and instance optional (`scene/pickDomain.ts:66-79`).
- Each `CorePick` consumer's replacement: frames' interpreter and `placements(draw)`, `truePick`, `locatePick`, `pixelFootprint` and `pickIn`; crs's `PickCamera`, `PickView`, `pickDesign`'s tile and item, and snapping.
- A handle is a plain record (an index plus a generation), resolved by the façade's page mirror (`worker-facade.md:196` and `:239`).
- The route resolves to the route as drawn, not a revision-tagged one (`scene/pick.ts:96-105`).
- Whether to keep `DrawHandle` (`types.ts:353-357`).
- `PickBound.camera`'s `FrameKey` (`Camera.ts:656`), and `AnchorHandle`'s body holding an `Ellipsoid` class (`types.ts:424`).
- Signal and cancel across a worker, with the façade settling superseded and disposed requests page side, and a second dispose.
- Depth with no identity.
- `View.support` for picking, and callers that coalesce.
- `in` follows CS-1518.
- Surface and changeset.

## Note (2026-12-04, placement)

Needs CS-1518 since 2026-12-04, on the owner's word: CS-1518 designs answers in any placement node's coordinates, with a pick saying which content and which node it hit (CS-1752's c3). The pick host API waits for that design, so what a pick answer holds isn't reworked.
