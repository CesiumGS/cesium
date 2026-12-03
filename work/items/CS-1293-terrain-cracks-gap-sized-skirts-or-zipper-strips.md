---
id: CS-1293
title: "Terrain cracks: gap-sized skirts or zipper strips?"
kind: decision
state: done
created: 2026-11-24
project: CS-17
needs: [CS-1292, CS-1640]
decider: owner
answer: "C: watertight seams (Recommended): No skirts inside the drawn set, so a translucent globe has no skirt artifacts; follow-ups: stitches in a worker, picks on stitches, morphs across a seam, the border's edges."
answered_at: 2026-12-03T03:06:39Z
answered_via: question-tool
answered_by: owner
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

- **C. Watertight seams with no skirts** (CS-1640, `docs/design/terrain-seams-spike.md`; built on `hitld/CS-1640-watertight-build` at `20551e4f7c`, which stays unmerged): every vertex is placed bit for bit the same by every draw that holds it (whole-meter tile centers, vertices on a float32-exact grid, and a vertex stage that sums the whole-meter offset from the eye with the vertex's offset first), and every drawn edge, matched or not, is stitched with the two tiles' own vertices, so there are no T-junctions. A closed edge hangs no skirt.
  - By eye at ×4 and ×10 (a probe, not a measurement): occlusion selects as many tiles as A and today's skirts, a third of what no skirts selects; the ×10 bands go as with A; the image is within 0.002% to 0.016% of A's; no pinholes; no visible skirts. A and C both show two thin lit slivers in the large ×4 shadow that today's skirts cover, unchanged with the slope bias at 0, so they look like real light past the ridge, not seams (not established).
  - The cascades' slope bias doesn't leak through closed seams: it moves depth, not coverage.
  - Costs: CPU per change of the drawn set about ten times A's (unoptimized: stitches rebuilt from every drawn set, in float64, on the page), about one more draw per terrain tile, small stitch meshes. As built, it takes skirts away through CS-1292's skirt words on the 192-byte record; one bit per edge would do.
  - Not built: picks on stitches, morphs across a seam (a morphing tile keeps its skirts), and the drawn set's border edges (they keep today's skirts). A translucent globe and picks aren't checked: Dyno has no setting or probe for them yet.
  - Dyno's run on CS-166's scenes is queued for the quiet window; its command is in the spike's note, and its verdict goes there.

**Recommendation: A.** Follow-ups if chosen: fit the depths in the record's spare word (or measure the growth first); find the ×10 streaks' cause, sizing unknown and morphing edges instead of keeping today's depth and rounding matched edges more finely.

## Notes

The owner, 2026-11-29: "is there not something more state of the art here that creates light tight seams without skirts? skirts cause other visualization problems when things are transluscent." On the owner's word it waits for CS-1640, a spike of watertight seams with no skirts, which adds an option C.

CS-1640 (2026-11-29) added option C above. The spike's own recommendation, not CS-1293's (which stays above and the answer stays the owner's): decide after its Dyno run. If the run agrees with the probe, C, for the translucent globe, with follow-ups (stitches built per seam in a worker, picks on stitches, morphs across a seam, the border's edges); if it shows a cost C can't carry, A, keeping C's exact placement for CS-933's ray casts.

## Answer

Open.

Asked with CS-1640's Dyno run, 2026-12-01T07-05-30-684Z-mac-apple, 24 of 24 valid, which agrees with the probe. The written recommendation above was A, and the spike's was C. The owner chose C. The build on `hitld/CS-1640-watertight-build` at 20551e4f7c becomes the base for the follow-up items.
