---
id: CS-1557
title: "The parent handle: one item class with a place of its own"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-554, CS-102, CS-1511]
---

> **Planned** from CS-572's scene-model design (`docs/design/scene-model.md`) and CS-1049's Appendix D row 9, relayed by orch-11 on 2026-11-29.

## Done when

- One item class with a place of its own: `SceneItem` and `ContentItem` merged.
- A parent handle (anchor, transform or group) and a matrix per item, with a world-tagged public parameter.
- A cycle check from the proposed parent, comparing slot and generation, and a synchronous re-parent operation (`world.setParent`, a working name) that rewrites the subtree's anchor slots.
- Orphans reset to the root and are reported once (CS-1049 rule 3, as amended by CS-1556).
- `removeTransform` stops the free at every item or group in the subtree, while `removeAnchor` still refuses.
- `Tile.items` (`streaming/Tile.ts`) and `ContentItem`'s `placed` move to slots on the item, and selection runs over each item's place.
- Tests for each, and CS-554's Dyno measurement includes a case with two items at two places.

## Note (2026-11-29, from a host)

A host asks "does this view draw this content?" by scanning all of `World.items` and checking each item's `viewMask` against the view's bit, since nothing lists a content's items. With one item class, the content keeps its items (for example `Tileset3D.items`, or a query by content), so the answer is a lookup, not a scan of the world.
