---
id: CS-1364
title: "The gltf kind's loose ends: an exact engine-kind allowlist, settle wakes the engine, puts outside a load, and IDs no pick names"
kind: work
state: proposed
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
