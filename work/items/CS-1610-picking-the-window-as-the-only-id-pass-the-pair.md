---
id: CS-1610
title: "Picking: the window as the only ID pass, the pair product and the stable-ID image"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1923, CS-1953]
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 4b, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The window is the only ID pass; the pair product and the stable-ID image (CS-1593) are render products.

## Notes

- Needs the owner's decision from 4a if its gate fails.
- Twins map to their source.
- `FragmentInput` and `postIdAt` change.
- The pair product lasts one tick.
- The stable-ID image builds its tables only while something reads it, within a budget, low word first, holding the feature's ID.
- Products and tables end through `destroyGpu`, keyed by draw handle; a per-draw table also ends when its draw is removed.
- GPU-bound pairs for a host's stable-ID set (the "set" step) are built here.
- `pickable`'s default.
- Surface, changeset and Lab parity.

## Note (2026-12-05, CS-1893)

The owner split step 4a into five pieces (CS-1893, "1: five pieces"): CS-1919 to CS-1923. This item now needs CS-1923 (4a-5, the A/B verdict), which needs every earlier piece, in place of CS-1609, which closes as the design-check item. If the gate fails, it also needs the decision item CS-1923 files.

## Note (2026-12-06, section caps)

It also needs CS-1953: the pick window draws section caps, and ID-writing GraphStages and render features are reported, before 4b removes the ID target.
