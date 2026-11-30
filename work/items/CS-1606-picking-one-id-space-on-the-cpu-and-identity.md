---
id: CS-1606
title: "Picking: one ID space on the CPU, and identity for the one hit"
kind: work
state: done
created: 2026-11-29
project: CS-191
claimed_by: orch-11-CS-1606
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 1, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The CPU holds one ID space of draw slots, and identity is computed for the one hit only, never for a table.
- CS-1442's 3000-primitive test lands here, and passes: this step removes the hang's cause.

## Notes

- No shader change and no 64-bit target.
- The hold covers ray casts and aborted maps, and is released once slots are turned into identity (`query/drawBackend.ts:122-134`, `scene/world/rays.ts:384-398`, `render/view/picks.ts:55-61`).
- The identity table reads the word (`scene/identity.ts:1830-1846`, `:1542` and `:1706`).
- The live row checks `identityAt`'s record.
- Started at once, as a pause exception the owner approved on 2026-11-29 ("CS-1503 steps 1 and 2"). In alpha.1 through CS-1442.
