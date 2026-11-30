---
id: CS-1608
title: "Picking: the encode-only renderer seam, RenderDevice.encodePicks"
kind: work
state: done
created: 2026-11-29
project: CS-191
needs: [CS-1607]
claimed_by: orch-11-CS-1608
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 3, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- Pick encoding and readback go through one renderer seam call, `RenderDevice.encodePicks`, on both backends; the renderer never settles a pick.

## Notes

- The pick-only tick runs inside `destroys.begin`/`end`.
- The window has its own view block.
- Rerun step 2's map and device rows.
- The seam's types: the view, the order against `RenderDevice.render`, the candidates and the hidden word, and candidate buffer sizes.
