---
id: CS-1364
title: "The gltf kind's loose ends: an exact engine-kind allowlist, settle wakes the engine, puts outside a load, and IDs no pick names"
kind: work
state: planned
created: 2026-11-25
project: CS-191
needs: [CS-556]
---

> **Proposal.** Source: CS-556's review and scoped check (glTF files load through the content-source seam), relayed by orch-11 on 2026-11-25. Why now: CS-556's checks left six small points in the gltf kind; none blocks its merge. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- `isEngineKind` accepts only an exact allowlist of the engine's own module URLs, and refuses any other `cesium:` URL (tested).
- `ContentModels` wakes the engine when it settles.
- A put under a key that isn't in flight is refused, or `ModelBatch`'s doc says the budget doesn't count it; the executor makes the call and lists it.
- A draw with feature IDs but no property table registers no whole-draw feature ID that no pick names, as CS-815 and CS-961 expect (tested with a fixture).
- `SourceKinds.isEngineKind` is tagged `@internal`.
- The handbook's glTF 2.1 sentence makes no claim about how unpublished references would load.
- Where CS-1049 (one lifetime and boundary design) has landed, the changes follow its rules.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
