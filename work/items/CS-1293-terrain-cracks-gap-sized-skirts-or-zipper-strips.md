---
id: CS-1293
title: "Terrain cracks: gap-sized skirts or zipper strips?"
kind: decision
state: planned
created: 2026-11-24
project: CS-17
needs: [CS-1292, CS-1640]
decider: owner
---

> **Decision for the owner.** Source: CS-166 (the ×10 cliff bands are shadows of terrain skirts). The owner asked for a spike before choosing (2026-11-24). Filed 2026-11-24.

## Question

Which closes the cracks between terrain tiles: gap-sized skirts or zipper strips? CS-166's fix for the ×10 cliff bands builds on the answer.

## Options and recommendation

The spike (CS-1292) built both behind a development knob and measured them on CS-166's Zermatt scenes at ×1, ×4 and ×10, shadows on and off (Dyno run `2026-11-25T12-10-13-694Z-mac-apple`, at commit `aeee7de201`, which stays unmerged). The report is `docs/design/terrain-cracks-spike.md`.

Every mode, today's skirts included, ran on a build whose draw record had grown from 176 to 192 bytes to carry the skirt depths, so the cost of that growth (about 9% more record bandwidth per draw in `cull.wgsl`) is unmeasured.

- **A. Gap-sized skirts:** each edge's skirt is as deep as the largest drop to its drawn neighbors' edges, plus the heights' quantization, rounded down to 1/128 of the tile's decoded depth. A matched edge's skirt is that rounding step, about 0.18 m at level 14 and 0.7 m at level 12, plus two height quanta: meters at ×10 on coarser tiles and the cascades' casters. Edges with no known neighbor, or a morphing one, keep today's depth.
  - The ×10 bands nearly all go, and at ×4 the large cast shadow stays whole: no light through cracks. Faint streaks stay at ×10; edges that kept today's depth and the rounding step are both untested causes.
  - Tiles, draws, triangles and the prepass, opaque and shadow passes as today, on the grown record; a small CPU cost per change of the drawn set.
  - Built without growing the record: the depths fit the record's spare word alone (for example four 6-bit rises and an 8-bit exponent), or the growth is measured in Dyno first.
- **B. Zipper strips:** no skirts; a strip joins the two edge polylines where they differ.
  - The bands go, but as built the strips leave the seams between matched edges (about three quarters of them) open: at ×4 light comes through the same cracks as with no skirts, pinholes show on shadowed cliffs, and occlusion sees through the seams, so the view selects two to three times as many terrain tiles, with slower passes. Why the seams open is a hypothesis (float32 placement from different tile centers, and per-triangle slope bias in the cascades).
  - Closing matched seams needs a skirt anyway, or bit-exact shared vertices, which tiles decoded on their own don't have. Picking, the translucent globe and morphs on strips are also still to build.

**Recommendation: A.** Follow-ups if chosen: fit the depths in the record's spare word (or measure the growth first); find the ×10 streaks' cause, sizing unknown and morphing edges instead of keeping today's depth and rounding matched edges more finely.

## Notes

The owner, 2026-11-29: "is there not something more state of the art here that creates light tight seams without skirts? skirts cause other visualization problems when things are transluscent." On the owner's word it waits for CS-1640, a spike of watertight seams with no skirts, which adds an option C.

## Answer

Open.
