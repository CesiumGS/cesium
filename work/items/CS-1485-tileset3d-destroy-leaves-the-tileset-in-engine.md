---
id: CS-1485
title: Tileset3D.destroy leaves the tileset in Engine.tilesets, so removing its anchor breaks every later tick
kind: work
state: planned
created: 2026-11-28
project: CS-191
---

> **Proposal** (CS-686). Source: a host application sharing one World across all its viewports, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: a destroyed tileset stops all loading for the whole engine, and nothing reports why. It's related to CS-1049 (one lifetime and boundary design) and CS-1469 (every asynchronous call settles). Size: small. Decider: the executor for the fix; the owner if `destroy`'s contract changes. Filed: 2026-11-28.

`Tileset3D.destroy()` leaves the tileset in `Engine.tilesets`. Once its anchor is removed with `World.removeAnchor`, the next tick throws `anchorCamera: <anchor> is not an anchor of this view's world`, and nothing loads after that. `Engine.removeTileset` has no doc comment, so it doesn't say whether it also destroys the tileset.

## Done when

- `Tileset3D.destroy()` removes the tileset from its engine, or refuses with a clear error while it's still registered. Either way, a destroyed tileset never reaches a tick. The choice follows CS-1049's ownership rules if they've landed.
- A tick never throws because one item's anchor is gone. The item is skipped and reported once in `Engine.errors`, and everything else keeps loading.
- `Engine.removeTileset` documents whether it destroys.
- Tests: destroy and then remove the anchor; remove the anchor while the tileset is still registered. In both, the other content keeps loading.

## Note (2026-11-29)

The host still calls `Engine.removeTileset` before `destroy`. CS-1511 (the ownership tree) has tilesets contained by their world, which settles the order.

## Note (2026-12-05, committed)

Committed into CS-560 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".
