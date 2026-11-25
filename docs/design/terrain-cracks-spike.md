# Spike: gap-sized skirts against zipper strips for terrain cracks (CS-1292)

**What this holds:** the spike the owner asked for before choosing how terrain cracks close (CS-1293): what was built, the settings, the data, what was measured and how, the costs, the A/B comparison, and the question it puts to the owner, with a recommendation. Written 2026-11-25. Measured values stay in Dyno's results store; this page gives verdicts in words and ratios, and the run IDs.

## The question

Which closes the cracks between terrain tiles: gap-sized skirts or zipper strips? CS-166's fix for the ×10 cliff bands builds on the answer.

Today every tile edge hangs a skirt five times its level's geometric error deep (`packages/core/src/globe/TerrainSource.ts`), because a tile doesn't know its neighbors when it is decoded. Under a vertical exaggeration the skirt hangs ten times as deep at ×10, just inside a steep wall, and casts the cliff bands (CS-166).

## What was built, and what merges

The measured build is commit `aeee7de201` on `hitld/CS-1292-skirt-spike`. It put both candidates behind one development knob, `terrainCracks.mode`, set in Dyno as `tune.terrain.cracks`, with today's skirts as its default:

- `skirts`: today's: every edge hangs five times its level's error.
- `gap`: each edge's skirt hangs as deep as the largest drop to its drawn neighbors' edges.
- `zipper`: no skirts; a strip joins the two edge polylines vertex to vertex where they differ.
- `none`: no skirts and nothing in their place: the floor the other two are measured against.

To reproduce a run, check out `aeee7de201` and run the command under "Settings and data".

Only the pure lookup merges: `packages/core/src/globe/terrainCracks.ts` and its tests. The knob, the draw-record words, the vertex-stage path, the strip draws and the tileset tick that ran them (`streaming/tileCracks.ts`) stay at `aeee7de201`, so nothing about drawing changes before the owner answers CS-1293.

Both candidates share the same lookup, which ran in each tileset tick:

- **The drawn set.** The tiles a view or a shadow cascade draws. The lookup runs when that set, the set of morphing tiles, or the mode changes, not every tick.
- **Neighbors by address.** For each edge of each drawn tile, the drawn tiles across it at any level: the neighbor's coarser ancestors up to the tile's own, the neighbor itself, and its finer descendants along the shared side, found through the set of drawn tiles' ancestors. Geographic tiling, wrapping in longitude, none across a pole.
- **Edge polylines.** Each tile's four edges from its resident heights (`GlobeTile.heights`), kept with them.
- **The drop.** The largest drop from this edge down to a neighbor's, where they overlap. Both are polylines, so the maximum is exact at their vertices.
- **What an edge meets.** "Matched" (within the two tiles' height quantization), "gap", or "unknown": a pole, no neighbor drawn, a neighbor without heights, or neighbors that leave part of the edge uncovered. An unknown edge keeps today's skirt in both candidates.
- **Morphs.** An edge whose tile or neighbor is morphing keeps today's skirt until the morph is done. Neither candidate follows a morph in this spike.

### Gap-sized skirts, as measured

- Each edge's skirt hangs the drop, plus both tiles' height quantization, plus 1 cm.
- The depths reach the GPU through the per-draw constants seam: two new draw-record words, `skirtRaise` (a byte per edge, in 128ths of the scale) and `skirtScale` (meters, 0 for the skirts as decoded). Rises round down, so a skirt never hangs shallower than asked, and hangs up to 1/128 of the tile's decoded depth deeper.
- So a matched edge's skirt is not a few centimeters: it is that rounding step, about 0.18 m at level 14 and 0.7 m at level 12 (from the level-zero error), plus two height quanta. Under ×10 that is meters on coarser tiles and on the cascades' casters.
- The vertex stage raises each skirt vertex along the body's up, as a geomorph moves a vertex, so a curvilinear map lifts it by the same height: the exaggeration deepens each skirt exactly as much as its crack.
- A skirt vertex finds its edge from its uv (a skirt copies its surface vertex's uv); a corner's takes the deeper of its two edges.

### Zipper strips, as measured

- Each tile's skirts rise fully (exact: the depths are the tile's decoded ones, or power-of-two fractions of them for an upsampled tile, down to 1/128).
- For each gap edge, the finer tile (or, between tiles of one level, the one whose edge is east or north) builds a strip that zips its polyline to the neighbor's, cut to where they overlap: `|a| + |b| − 2` triangles.
- A tile's strips are one mesh and one draw beside its own, built on the CPU when its neighbors change and removed when it leaves the drawn set. The strip draw goes through the geometry submission seam like any mesh, with the tile's material, parent transform, `(n̂, h)` profile for a curvilinear map, and, copied from the tile's record each tick, its views, cascades and imagery. Strips are double-sided, since a strip may lie either way up across its crack.
- Not built in the spike: picking on strips (a pick through a crack finds what is behind it) and following a morph.

## Settings and data

- **Scene:** `vex-x10-zermatt` (`bench/suite/catalog/dev.json`), CS-166's: the vertical-exaggeration example, `view=zermatt-close`, Cesium World Terrain, Bing imagery and OSM Buildings, the crop `cliff`, on the example host's settle fix (the settle rule waits for the scene's tilesets).
- **Run `2026-11-25T12-10-13-694Z-mac-apple`** (at `aeee7de201`): `dyno measure start suite --scenes vex-x10-zermatt --reps 1 --sweep param.x=1,4,10 --sweep view.shadows=true,false --sweep tune.terrain.cracks=skirts,gap,zipper,none --reference tune.terrain.cracks=skirts --reference-reps 2`. Thirty runs, all valid, none with warnings. The reference's two captures of each point agreed within a small noise floor.
- **Every mode ran on the 192-byte record.** The measured build grew the draw record from 176 to 192 bytes for every draw, today's skirts included, so the comparison doesn't measure the growth itself: about 9% more record bandwidth per draw in `cull.wgsl`, and more in every pass that reads records.
- **Metrics:** the image difference from today's skirts in the crop and the whole image (`pixelDiffShare`, the share of pixels whose linear luminance changes by more than 0.1; FLIP), by eye on the end images; tiles drawn, draws and triangles; GPU time of the prepass, opaque and shadow passes; the spike's counts (`cracks.*`: lookups, their CPU time, edges by kind, strips and their bytes).
- **Today's drawing unchanged:** the Lab's `globe` and `parity` suites (`dyno lab globe parity --commit`) gave identical results at the base commit `f9ac999bc6` and at `aeee7de201`, timing aside, with the knob at today's skirts.
- **Shadows off** isolates what fills cracks in the color pass; **shadows on** adds the cascades, where the bands and the light through cracks are.

## Findings

- **The cliff bands.** At ×10, gap-sized skirts remove nearly all of them; a few faint streaks stay near the top of the wall. Two untested causes could leave them: edges that kept today's depth (an unknown neighbor or a morph), and the rounding step above, meters deep at ×10 on coarser and caster tiles. Zipper strips and no skirts remove all of them. At ×4 the faint bands go in all three.
- **Light through cracks.** At ×4, gap-sized skirts keep the large cast shadow on the far slope whole, as today's skirts do. Zipper strips cut the same lit gaps into it that no skirts do, and their shadowed image differs from today's in as large a share of the crop as no skirts. Gap-sized skirts change about a third of that share at ×4, and much less at ×10.
- **Pinholes.** With zipper strips and with no skirts, bright single pixels are scattered over the shadowed cliffs at ×4 and ×10. Gap-sized skirts show none.
- **Why the strips don't seal.** About three quarters of the edges are matched: their neighbors' polylines are the same within the heights' quantization. Zipper mode gives a matched edge neither a skirt nor a strip, and relies on both tiles meeting exactly. A hypothesis, not tested: they don't meet, because the two tiles place the shared vertices from different centers in float32, and the cascades push each caster triangle away by its own slope bias, so a seam opens by a rounding error in the color pass and by more in the shadow map. Gap-sized skirts hang a skirt on every matched edge (the rounding step above), which closes both. A strip only fills the gap edges, the minority.
- **Occlusion sees through the seams.** With zipper strips or no skirts, the view selects two to three times as many terrain tiles as today, at every exaggeration, with or without shadows: tiles behind the terrain are seen through the open seams and refined. Gap-sized skirts select as many as today's skirts.
- **Cracks in the color pass.** With shadows off, every mode's image is within a few pixels of today's at ×1 and ×4: from this view, cracks are rare in the color pass. At ×10, no skirts leave visible cracks (FLIP several times the others'), which zipper strips and gap-sized skirts fill.
- **Edges deeper than today's skirts.** In one run of thirty (×4, gap-sized, shadows off) one edge's drop was deeper than the skirt it was decoded with: a crack today's skirts leave open. Gap-sized skirts kept today's depth there (a rise never lowers a skirt).
- **Unknown edges.** In gap mode, a fifth to a quarter of the edges were unknown, and kept today's depth: the drawn set's border (the cascades' casters included), the poles' side, morphs, and neighbors that cover part of an edge.

## Costs

### Measured (run `2026-11-25T12-10-13-694Z-mac-apple`)

- **CPU.** The lookup and sizing in gap mode are a small cost per change of the drawn set, which changes many times while the view settles. Zipper mode takes two to four times as long per change (strip builds, and three times the tiles).
- **GPU time.** Gap-sized skirts: the prepass, opaque and shadow passes within a couple of percent of today's, either way. Zipper strips: the opaque pass slower by about a tenth to a sixth and the shadow pass by up to about a third, from the extra tiles more than from the strips.
- **Draws and triangles.** Gap-sized skirts: as today. Zipper strips: about twice the draws and up to twice the triangles, again from the extra tiles; the strips themselves are one draw per owning tile.
- **Memory.** Strips are small next to terrain's own bytes. The extra tiles zipper mode selects cost far more. Gap-sized skirts add nothing beyond the record words.
- **Not measured:** the record's growth from 176 to 192 bytes, since every mode, today's skirts included, ran on the grown record.

### By construction

- **CPU, both candidates.** The lookup runs only when the drawn set, the morphing set or the mode changes. Per drawn tile it makes four neighbor searches (bounded by the drawn set) and walks each edge's polylines once per neighbor. Edge polylines are made once per resident heights and kept with them. Zipper strips add their build, and a mesh upload, for each tile whose neighbors changed; tiles whose neighbors didn't keep their strips.
- **GPU memory, gap-sized skirts, as measured.** No new geometry: the skirts are the decoded ones, raised. Two words per draw record: the record grows from 176 to 192 bytes for every draw in a world, not only terrain's.
- **GPU memory, zipper strips.** A strip has `|a| + |b|` vertices and `|a| + |b| − 2` triangles. At 48 bytes a vertex (position, normal, uv, the `(n̂, h)` profile) and 12 bytes a triangle, a strip costs about 108 bytes per edge vertex it joins. A skirt costs a vertex as large as a surface vertex per edge vertex, plus two triangles per segment, which a decoded tile carries in every mode: zipper strips add to it, they don't replace it. One more draw per tile that owns strips, with its record.
- **Vertex stage, gap-sized skirts.** Skirt vertices only: a uv read, four byte unpacks and the body's up (one normalize and three dot products). Surface vertices take one comparison.
- **Draws.** Gap-sized skirts add none. Zipper strips add one per owning tile, in its own batch, and the cascades draw them too.

### The seams and files each one touched in the measured build

| | Gap-sized skirts | Zipper strips |
| --- | --- | --- |
| Per-draw constants seam | Two record words (`render/layout.ts`, `render/drawConstants.ts`, `shaders/common.slang`) | The same words, to take skirts away |
| Vertex stage | `shaders/surface.slang`: the rise, folded into the geomorph's move | The same |
| Geometry submission seam | None | A mesh and a draw per owning tile |
| World | `setDrawSkirts` | `setDrawSkirts`, `followDraw`, `addMesh`, `addDraw` |
| Streaming | `streaming/tileCracks.ts`, one call in `tilesetUpdate.ts` | The same, and strip lifetime |
| Picking | Unchanged: skirts pick as today | Strips aren't pickable in the spike |
| Morphs | Edges keep today's skirts while either tile morphs | The same; strips would have to morph with both tiles |

## Among the other things

- **Translucent globe.** Skirts are hidden where the terrain is less than opaque (`terrainAlpha`), and a resized skirt keeps that. A strip is a surface of its own: under a translucent globe it would blend as a surface and darken the crack line. Gap-sized skirts need nothing new here; strips would need the skirt rule carried to a second draw.
- **Picking along cracks.** Gap-sized skirts pick as today's do. Strips fill the crack in the color pass but not in picks until they carry their tile's feature.
- **Imagery on strips.** A strip takes its owner's imagery slice, and its uv along the owner's edge, so it shows the imagery at the boundary, stretched across the crack's height. A skirt shows the same.
- **T-junction pinholes.** A strip's vertices are the two polylines' own, but placed from float64 heights relative to its own origin, not the tile's center-relative float32 positions, so its edges may miss a tile's by a rounding error and leave pinholes on screen. A skirt overlaps its neighbor's surface below the crack and leaves none; a matched edge's sized skirt (the rounding step above) covers the same rounding.
- **Visible skirts and overdraw.** A gap-sized skirt hangs only as deep as its crack, so the part of today's curtain that pokes out below a steep neighbor, and its overdraw, are gone.

## The A/B comparison

| | Gap-sized skirts | Zipper strips (as built) |
| --- | --- | --- |
| Cliff bands at ×10 | Nearly all gone; faint streaks, cause untested | Gone |
| Light through cracks at ×4 | None: the cast shadow stays whole | Lit gaps, as with no skirts |
| Pinholes | None seen | Scattered over shadowed cliffs |
| Occlusion | As today | Seams leak: two to three times the tiles |
| CPU per drawn-set change | Small | Two to four times gap's |
| GPU passes | As today, on the grown record | Slower, from the extra tiles |
| Memory | Two record words per draw (growth unmeasured) | Small strips, plus the extra tiles |
| Picking, translucency, morphs | As today's skirts | Not built: strips need each |
| What a fix still needs | Depths without growing the record; sizing unknown edges and morphs | Watertight matched edges first |

Not measured in this spike: a fast camera flight's peak, level changes in motion (the runs measure the settled end, with the loading before it), picking along cracks, the translucent globe, and the record's growth. Those are reasons for the follow-ups below, not results.

## Recommendation

**Gap-sized skirts (option A of CS-1293).** They remove the bands and keep the shadows whole, at today's cost in tiles, draws and GPU time on the grown record, with a small CPU cost per change of the drawn set and no new geometry. Zipper strips, as built, don't close the seams between matched edges, which are most of them: closing those needs either a skirt on every matched edge (which is gap-sized skirts' floor) or tiles that share bit-exact vertices, which quantized-mesh tiles decoded on their own don't.

If the owner chooses A, the follow-ups are:

- **Depths without growing the record.** The measured build took the record's spare word (172) for `skirtRaise` and a new one for `skirtScale`, which grew the record. Either fit the depths in word 172 alone (for example four 6-bit rises and an 8-bit exponent for the scale), or measure the growth in Dyno before keeping it.
- **The streaks left at ×10:** find which cause leaves them. Size an unknown edge from what is known (for example the drop to the coarsest tile that could be drawn across it) instead of today's depth, carry a morph's height change in the depth instead of keeping today's, and round a matched edge's depth more finely than 1/128 of the tile's.
- **Notes from the review of the measured build,** for whoever builds it: a change in which tiles morph was detected by count, not by set; gap sizing didn't rerun when a tile's heights changed; the `cracks.*` Dyno metrics had no labels; a strip's uv was wrong across the antimeridian; and a draw-to-draw copy like `followDraw` must map content handles (through the content layer's `DRAW_SETTERS`) or stay off `DrawSink`.
- **CS-166's fix** then builds on it: gap-sized skirts on, today's caster bias kept.
