---
id: CS-1442
title: A pick with nothing under the pixel resolves while the on-demand loop is idle
kind: work
state: done
created: 2026-11-25
project: CS-191
needs: [CS-1606, CS-1607]
claimed_by: orch-11-CS-1607
---

> **Planned (2026-11-26): the host reproduced it as a hang of the page's main thread.** The chief of staff planned it as a call, in alpha.1, since a pick that never returns freezes the host page. Proposal text follows. Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: a pick may never resolve. Unconfirmed: the host saw one hang after picks with nothing under the pixel while the on-demand loop was idle. Related: CS-1064 (picks are served one a tick, from unbounded queues). Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- A pick with nothing under the pixel resolves to `undefined` within a few ticks, even when the on-demand loop is idle, as its doc says. A test reproduces the idle case, or the item records that it can't.

## Reproduction (a host application, packed set bf1eaf1192, 2026-11-26)

- **Setup:** headless Chrome with WebGPU, a 1396 by 774 canvas. The only content is one scene item: a 3D Tiles 1.1 tileset with 4,804 features in one tile, with identity `{ scope: "global", property: <the host's 64-bit element-ID property> }`. The camera is fitted, and the tile loads (loaded 1).
- **What happens:** `view.pick(698, 387)` resolves "nothing" in about 2 ms, and `view.pick(558, 387)` in 15 ms. `view.pick(837, 387)` never returns. The page's main thread then runs at 99 to 127% of one core for over 80 seconds, its own timers stop firing, and it answers no evaluation. The GPU process stays near idle, and `framesRendered` doesn't change, since the loop is on demand.
- **Control:** a 53-feature tileset with the same identity hits at the canvas center and resolves in about 40 ms, a named key with the item's ID, every time over 4 runs. Removing and destroying content before adding the large tileset still hangs at the same pixel.
- **The host's guess, unverified:** the pick finds a hit on this content and loops while resolving it, perhaps in the named-ID lookup through the identity property. That property's values are 64-bit integers, so the key-text rule (CS-1363) is in the path.

## Done when (added)

- The loop is found and fixed, with a test that reproduces it on a synthetic tileset of a few thousand features with a 64-bit identity property.
- Every loop on the pick path is bounded, and a pick that can't resolve reports through `Engine.errors` and resolves, never spinning the main thread.

## Note (2026-11-29, closes with the picking restructure)

The owner, through the question tool: "Yes, steps 1 and 2 (Recommended)". This item needs CS-1606 (one ID space, identity for the one hit, which removes the hang's cause and carries this item's 3000-primitive test) and CS-1607 (the pick query service), so alpha.1 waits on them. It closes with CS-1607's evidence; its own branch stays unmerged, as CS-1503's design says.

## Closed (2026-11-29, with CS-1607)

The hang's cause went with CS-1606: a pick computes the identity of its one hit, and `test/pickManyPrimitives.test.ts` picks a tile of 3000 primitives with keys above 2⁵³ with one identity computed. CS-1607 makes the pick query service the only place a pick settles, and every pick settles: `test/pickSettles.test.ts` resolves a pick with nothing under the pixel while the on-demand loop is idle within one tick, with no render, and settles each fault (an encode that throws, a map that rejects, a lost device, a resolve that throws, a view removed or disabled mid-flight, the engine ended, a full queue, a superseded request) exactly once. A pick that fails reports in `Engine.errors` with the kind `"pick"`. On "every loop on the pick path is bounded": the loop that hung, identity for every row of every primitive's table, went with CS-1606 ("resolves the hit's named key in bounded work" in `test/pickManyPrimitives.test.ts`), and the service bounds each view's work, `PICKS_PER_TICK` a tick and `MAX_PENDING_PICKS` waiting (`test/pickService.test.ts`); the renderer's other loops on the path run over the engine's views and the world's globes, terrain regions, batches and slabs, never over a count read back, and no test audits every loop. This item's own branch stays unmerged, as CS-1503's design says.
