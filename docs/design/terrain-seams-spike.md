# Spike: watertight terrain seams with no skirts (CS-1640)

**What this holds:** the spike the owner asked for before answering CS-1293: whether terrain tiles can meet with no skirts and no light through their seams, what was built, the settings, what was checked and how, the costs, the A/B comparison against gap-sized skirts and today's skirts, and the decision it puts to the owner. Written 2026-11-29. The Dyno measurement the done-when asks for hasn't run yet: its command is below, and a later round writes its verdict here. Until then, the findings are by eye and from a probe, not measurements.

## The question

CS-1292 compared gap-sized skirts (CS-1293's A) with zipper strips (B). Its strips left the seams between matched edges open, and its hypothesis was that two tiles place a shared vertex from different centers in float32. The owner asked whether something closer to the state of the art closes seams with no skirts at all, since skirts cause other problems under a translucent globe. This spike builds that and asks: should CS-1293 choose watertight seams (a new option C) over gap-sized skirts?

## What was built, and what merges

Two branches, as CS-1292's spike had:

- **Merges** (`hitld/CS-1640-watertight-seams`): the pure parts, `packages/core/src/globe/terrainSeams.ts` and `test/terrainSeams.test.ts`, this note, CS-1293's option C and the handbook's sentence. Nothing in the engine calls the module there, so nothing about drawing changes before the owner answers CS-1293.
- **Stays unmerged** (`hitld/CS-1640-watertight-build`, commit `20551e4f7c`): the build the Lab checks ran on and the one tonight's Dyno run measures. It carries CS-1292's measured build (`aeee7de201`: the knob `tune.terrain.cracks` with `skirts`, `gap`, `zipper` and `none`, on the 192-byte draw record), adapted to main's LOD transitions, and adds a fifth mode, `watertight`, beside them.

The watertight mode has three parts.

### Bit-identical placement

- **Decode.** With the knob on when a tile is requested, a tile's center is rounded to whole meters, and each vertex's Earth-fixed float64 position is snapped to a power-of-two grid (`seamGrid`): the finest whose 2^24 steps span four times the tile's radius. That is about 0.5 mm for a level-14 tile, within a factor of four of float32's own step at that distance from the center. A vertex's offset from any whole-meter center within four tile radii is then exact in float32. Data tiles and upsampled tiles both decode this way. One function, `seamVertex`, places a vertex in both the decoder and the stitch builder, so both hold the same float64 value.
- **Vertex stage.** A draw flagged `RecordFlags.seamExact` takes an exact path (`surface.slang` `seamPosition`; its float32 twin is `exactRender`). The cull kernel writes the origin's whole-meter offset from the eye to the draw item (`cullTables.slang` `seamDrawn`): an integer difference, exact. The vertex stage adds the vertex's exact offset to it first. The sum is the correctly rounded value of one real number, the vertex's offset from the eye's whole meters, whichever draw holds the vertex. Then it adds the exaggeration's lift, which comes from the vertex's `(n̂, h)` attribute alone and is the same bits in every draw. Then the eye's fraction, then the anchor's axes. Today's path rounds the center's offset from the eye first, differently for each center (`centerRender`). That is CS-1292's hypothesis, and `test/terrainSeams.test.ts` shows it on planted tiles.
- **Against reassociation.** Dawn compiles with relaxed math on Apple GPUs, which may reorder float sums (`common.slang` `SplitPosition`). The first sum goes through an integer OR with a word that is 0 at run time, the low bits of a small whole number in the item, so no float addition can move across it.
- **Fallbacks.** A draw whose transform isn't a whole-meter translation in its anchor's axes, or whose placement moves a vertex by its position (a lattice or a route), takes today's path.

### Stitches with no T-junctions

- Across every drawn edge, matched or not, the coarser side's edge polyline is zipped to the run of its neighbors' polylines, vertex to vertex in order along it, joints included (`buildSeams`). Every segment on either side is then the edge of exactly one stitch triangle, so no vertex lies inside another triangle's edge.
- Stitches use only the tiles' own vertices. A triangle whose vertices coincide is dropped, so a vertex both tiles place at the same float64 value is simply shared. Where three or four tiles meet, a corner patch closes the sliver between their corner vertices.
- A tile's vertex buffer is shared by every view and shadow cascade, and each draws its own neighbors. So stitches are draws of their own, not rewritten tile vertices: one per tile and set of views, built for each view's drawn set and each view's casters. A stitch triangle goes in the draw of the finest tile it touches, at that tile's whole-meter center, which keeps every vertex's offset exact.

### No skirts

An edge loses its skirt when every set that draws the tile closes it. Other edges keep today's skirt: the drawn set's border, edges whose neighbors cover only part of them, and edges toward a tile in a LOD transition. The spike leaves morphs on skirts, as CS-1292 did: a morphing tile's vertices move off their stored positions, so its seams aren't stitched until it is done.

## Tests (Node, `test/fakeGpu.ts`)

- `test/terrainSeams.test.ts` (merges): planted tiles near Zermatt at a level change (a level-12 tile and two level-13 tiles, five and seven vertices on their edges) and at a corner where four level-13 tiles meet. Every stitch vertex lands on its tile's own render-space position, to the bit. Every edge is used by exactly two triangles but on the planted area's border. Today's path, each tile from its own center in float32, puts shared points apart.
- `test/terrainSeamsWorld.test.ts` (build branch): the level change decoded from quantized-mesh bytes with the watertight option, drawn in a world on the fake device and stitched by the tileset tick. It checks the flag, whole-meter transforms, skirts raised on closed edges, every stitch vertex against the tiles' own to the bit through the GPU table's transforms and the meshes' float32 offsets, and every edge for two triangles.
- Mutations of the fix fail both: centers not rounded to whole meters (each tile placed from its own center in float32), and the decoder's grid snap removed.

## By eye (Lab, under the GPU lock; not a measurement)

A probe loaded CS-166's `vex-x10-zermatt` scene in the example host on a dev server of the spike's own, with the knob set, and saved the settled view and the spike's counts. It ran at ×4 and ×10, shadows on, for `skirts`, `gap`, `watertight` and `none`. At ×4 it also ran with the casters' slope bias at 0, and at ×10 with the skirts debug view. Images stay outside the repository.

- **Occlusion sees nothing through the seams.** Watertight selects as many terrain tiles as today's skirts and gap-sized skirts: 138 against 140 and 138 at ×4, and 247 against 248 and 247 at ×10. With no skirts the view selects 419 and 793, three times as many, as CS-1292 saw with zipper strips. That is the clearest sign the seams are closed in the depth pyramid.
- **The cliff bands.** At ×10 watertight removes them as gap-sized skirts do. The two images differ in 0.002% of pixels at ×10 and 0.016% at ×4, at building edges. Against today's skirts both differ in about 3% of the image at ×10 (0.6% of the cliff crop) and 1% at ×4: the bands and the skirts' own shadows.
- **Light through cracks.** At ×4, today's skirts keep the large cast shadow on the far slope whole. Gap-sized skirts and watertight both show the same two thin lit slivers inside it, and no skirts shows wider lit gaps at the same places. Setting the casters' slope bias to 0 leaves the slivers. Both candidates close every seam they know, by different means, so the slivers most likely aren't seams: they look like sunlight past a notch in the ridge that today's deep skirt curtains shadow over. CS-1292 saw the shadow whole with gap-sized skirts on 2026-11-25, under another sun. This is not established. A ray cast along the sun from those pixels against the float64 terrain would settle it.
- **Pinholes.** None seen with watertight. The few pixels where it differs from gap-sized skirts are at building edges.
- **Visible skirts.** With the skirts debug view at ×10, today's skirts show 2 magenta pixels and watertight none.
- **Coverage.** At ×4, 380 of 560 tile edges were closed. The rest kept their skirts: 125 at the drawn set's border, with no drawn neighbor, and 26 with partial or overlapping cover. None were left for morphs or for neighbors not decoded watertight. At ×10, 686 of 988 were closed.
- **Not checked by eye:** picks along seams and a translucent globe. The example host has no setting for the globe's opacity and no hook for picks. The same gap is why the Dyno run below can't cover them (see the questions in the report).

## Does the cascades' slope bias leak once coverage is watertight?

Not that this spike could see. A slope-scaled bias moves a caster triangle's depth, not its coverage. Once the seams are closed it can shift where a shadow's edge falls, but it can't open a hole in the shadow map. CS-1292's pinholes and lit gaps went with watertight coverage. The two slivers that stay at ×4 are the same with the slope bias at 0. The Dyno run below measures the cascades with shadows on and off.

## Costs

### From the probe (not a measurement; Dyno's verdict replaces these)

- **CPU per change of the drawn set:** about ten times gap-sized skirts' at ×4 and twelve times at ×10. The stitches are rebuilt from every drawn set when anything changes, and placing each vertex calls the ellipsoid in float64. Neither is optimized: stitches could be cached per seam and built in a worker.
- **Draws:** about one stitch draw per terrain tile (109 at ×4, 208 at ×10), against none for gap-sized skirts. Stitch triangles are about 1.4% of the scene's triangles at ×4.
- **Tiles selected:** as today.

### By construction

- **GPU memory:** stitches are small, about 48 bytes per vertex and 12 per triangle, a few hundred kilobytes in these views. Skirts stay in every tile's mesh: they are raised to nothing on closed edges, not removed.
- **Vertex stage:** a seam-exact draw takes the placement's move alone and adds three terms in order: a few more adds and an integer OR per vertex.
- **Draw record:** no word of its own: the flag is a free bit of the flags word, and the exact offset rides in the draw item's spare lane. As built, it takes closed edges' skirts away with CS-1292's two skirt words, on the 192-byte record (CS-1375). One bit per edge would do: a closed edge's skirt rises all the way or not at all.
- **Precision:** vertices snapped to a grid about as fine as float32's step at a tile's size, so each vertex moves by up to about 0.25 mm per axis (half the grid's 0.5 mm) from its decoded float64 position; render-space positions are as precise as today's, and the same in every draw while the eye is within 2^24 m (16.7 Mm) of the tile. Beyond that the whole-meter offset from the eye rounds to a multiple of 2 m or more, differently for each center, so draws can differ by a few meters (below float32's step at that distance); the test asserts that bound, not bit-identity. Tiles over about 4.2 Mm in radius (levels 0 and 1) get a grid of 1 m or more and aren't watertight. Stitches are wound counterclockwise from outside, as the tiles' own triangles are, whichever edge they run along.

## The A/B comparison

|                                 | Today's skirts              | Gap-sized skirts (A)                | Watertight seams (C)                              |
| ------------------------------- | --------------------------- | ----------------------------------- | ------------------------------------------------- |
| Cliff bands at ×10              | Present                     | Nearly all gone                     | Nearly all gone, as A                             |
| Large shadow at ×4              | Whole                       | Two thin lit slivers (cause open)   | The same slivers as A                             |
| Occlusion (tiles selected)      | 140 / 248                   | 138 / 247                           | 138 / 247                                         |
| Pinholes                        | None                        | None                                | None seen                                         |
| Skirts drawn                    | Every edge                  | Every edge, sized                   | Unclosed edges only (border, cover, morphs)       |
| Translucent globe               | Skirts hidden, cracks show  | As today                            | No skirt to hide on closed edges (not checked)    |
| Picking along seams             | Skirts pick                 | Skirts pick                         | Stitches don't pick yet                           |
| CPU per drawn-set change        | None                        | Small                               | About ten times A's (unoptimized)                 |
| Draws                           | As today                    | As today                            | About one more per terrain tile                   |
| Draw record                     | 176 bytes on main           | 192 (or the spare word)             | 192 as built; four bits would do                  |
| Morphs                          | Skirts                      | Today's depth while morphing        | Skirts while morphing                             |

## The decision for the owner

CS-1293 gets an option C: watertight seams. It closes the seams with no skirts on closed edges, with occlusion and the cliff bands as gap-sized skirts have them, and adds what A can't: a translucent globe with no curtain under its edges, and edges with nothing hanging below them. Its costs are CPU per change of the drawn set (unoptimized, about ten times A's), about one more draw per terrain tile, stitches that don't pick or morph yet, and skirts kept at the drawn set's border.

**Recommendation:** decide after tonight's Dyno run. If it agrees with the probe (no light through seams, tiles and pass times as A's), choose C for the translucent globe and plan its follow-ups: build stitches in a worker and per seam, pick on stitches, morph across a seam, and size or stitch the border edges instead of keeping today's skirts. If the run shows a cost C can't carry, choose A, and keep C's exact placement for CS-933's ray casts.

## The measurement (to run in tonight's quiet window)

From a worktree of `hitld/CS-1640-watertight-build` at `20551e4f7c`, after `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline`:

```sh
npx --no-install @cesium/dyno measure start suite --scenes vex-x10-zermatt --reps 1 \
  --sweep param.x=1,4,10 --sweep view.shadows=true,false \
  --sweep tune.terrain.cracks=skirts,gap,watertight \
  --reference tune.terrain.cracks=skirts --reference-reps 2 --caller orch-11-CS-1640
```

It covers cracks and light through them, pinholes, tiles selected, pass times, draws and triangles, and the CPU cost per change of the drawn set (`cracks.seamCpuMs` over `cracks.seamUpdates`, beside gap's `cracks.cpuMs` over `cracks.updates`), on CS-166's scene at ×1, ×4 and ×10 with shadows on and off. It can't cover a translucent globe or picks along seams until Dyno has a setting for the globe's opacity and a pick probe.
