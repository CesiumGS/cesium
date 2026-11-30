---
id: CS-1640
title: "Spike: watertight terrain seams with no skirts, bit-identical edge vertices and stitched level changes, measured against gap-sized skirts"
kind: work
state: in-progress
created: 2026-11-29
project: CS-17
claimed_by: orch-11-CS-1640
---

## Done when

- Behind a development knob beside CS-1292's modes, terrain draws with no skirts:
  - every vertex on a tile edge is placed bit-identically by both tiles that share it, from the same float64 value through the same arithmetic (for example relative to the eye, split high and low), not from each tile's own center in float32;
  - where two edges' polylines differ (a level change, or vertices one side lacks), the seam has no T-junctions: the coarser side is re-indexed or stitched with triangles that use only the two tiles' own vertices.
- A Dyno run measures it against gap-sized skirts (CS-1293's A) and today's skirts on CS-166's Zermatt scenes at ×1, ×4 and ×10, shadows on and off, plus a translucent globe, picks along seams and the shadow cascades: cracks and light through them, pinholes, tiles selected, pass times and CPU cost per change of the drawn set.
- The report says whether the cascades' slope bias leaks once coverage is watertight (CS-1292's report suspected it), and adds option C to CS-1293 with its costs.

## Notes

The owner, on CS-1293 (2026-11-29): "is there not something more state of the art here that creates light tight seams without skirts? skirts cause other visualization problems when things are transluscent." After a web survey (Livny, Kogan and El-Sana's seamless patches, 2009; Hoppe's geometry clipmaps and their zero-area stitches; the rasterizer's top-left rule; Nanite's locked cluster boundaries; CDLOD), the owner chose this spike before answering CS-1293. CS-1292's report (`docs/design/terrain-cracks-spike.md`) gives the hypothesis: its zipper strips left matched seams open because the two tiles place shared vertices from different centers in float32.

Not decided here:

- CS-1293's answer, which stays the owner's.
- A watertight hierarchy built offline for terrain we tile ourselves, which is not filed.
- Morphs across a seam (CS-1292 kept skirts on morphing edges), which the spike may leave on skirts and report.
- The draw record's size (CS-1375).

Related: CS-933 (ray casts watertight at a shared edge), CS-1374 (the crack measurements CS-1292 left).
