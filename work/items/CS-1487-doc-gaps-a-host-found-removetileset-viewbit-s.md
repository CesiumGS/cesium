---
id: CS-1487
title: "Doc gaps a host found: removeTileset, viewBit's mask, a view's id in TilesetStats, anchor name uniqueness, disabled views and maxViews"
kind: work
state: done
created: 2026-11-28
project: CS-437
claimed_by: orch-11-CS-1487
---

> **Proposal** (CS-686). Source: a host application sharing one World across all its viewports, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: each gap made the host guess, or test to find out. Size: small. Decider: the executor; the owner for any default that changes. Filed: 2026-11-28.

## Done when

The public declarations say:

- whether `Engine.removeTileset` destroys the tileset (see CS-1485);
- that `Engine.viewBit` returns the mask value (`1 << n`), not the index `n`;
- what "per view id" means in `TilesetStats.selected`, since `View` declares no id: either `View` gains a read-only id, or the stats are keyed by something a view does declare;
- whether `World.addAnchor`'s names must be unique, and what happens if they aren't;
- whether a disabled `View` still selects and fetches;
- `EngineOptions.maxViews`'s default.

A test pins each behavior the docs now state, where it isn't already tested.

## Note (2026-12-05, committed)

Committed into CS-621 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".

## Note (2026-12-05, closed)

The declarations now say each: `Engine.removeTileset` removes and destroys (done under CS-1485); `Engine.viewBit` returns the mask `1 << n`; `TilesetStats.selected` is keyed by that `n` (`31 - Math.clz32(viewBit)`), and `View` declares no id; `World.addAnchor`'s names needn't be unique; a disabled view selects and fetches nothing; `maxViews` defaults to 16 and is capped at 32 by the mask. `test/engineViewsAnchorsDocs.test.ts` pins each. No handbook tab describes these, so none changed.

## Note (2026-12-05, the owner's answers)

CS-1861 answers this item's four questions: add `Engine.viewId(view)`; a removed view's `viewBit()` throws; `Engine.create` throws for `maxViews` above 32; view numbers are reused for now. The design for more views is CS-1862.
