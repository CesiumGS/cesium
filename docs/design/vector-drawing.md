# Vector drawing: lines, polygons, labels and CAD styles on one path (design, 2026-11-24)

**What this holds:** The design CS-258 asks for: one drawing path for points, strokes, fills and glyphs, shared by vector layers, CAD display styles, B-rep edges and the engine's own overlays. It says what each producer hands the path, how each kind is culled, styled and drawn, where it sits among the view's passes, how it meets draping (CS-654), and what the first increment (CS-261) must draw so that GeoJSON (CS-661), MVT (CS-557) and Esri feature services (CS-558) can follow it. The plan that turns it into work is [2026-11-24-vector-drawing.md](../superpowers/plans/2026-11-24-vector-drawing.md).

> **Superseded in part (2026-11-29, [wgsl-input.md](wgsl-input.md)):** `VectorStyle` moves to cesium-runtime's 1.x front end, not onto Cesium IR (CS-1232 merges into its follow-up F4), and Slang is the expressive styling language (CS-1462).
>
> **Extended (2026-11-30, [vector-seam.md](vector-seam.md), CS-1461):** the path becomes an algorithm-neutral seam: marks in geometric meaning, records with exact curve sources and coverage functions, paint over a fixed set of vector inputs, and the engine's algorithms private behind them. Under the owner's CS-1671 A, content styling is declarative and Slang is for trusted code only, which supersedes the Slang styling in the banner above. Records are built from feature rows in the engine (vector-seam.md, section 9).

**Read first:** "Decisions at a glance" (section 1), "The first increment" (section 12) and "The owner's answers" (section 13).

**What it read.** Main at `945cdd9764`, 2026-11-24. A claim about existing code or documents is marked _checked_ (read on that commit, in the file named) or _unverified_. Everything about the new path is design, not code. Type sketches fix ideas; they aren't an API.

**Its inputs:**

- [cad-display-extensions.md](cad-display-extensions.md) (owner, 2026-11-08): one line and point path; a material's line style and a style's stroke reach the same shader; planar fill's order by IDs, not a general depth shift; occlusion feedback rules.
- [transforms-and-instancing.md](transforms-and-instancing.md), "Billboards, points and decals": vertex pulling, programmable shading, GPU-driven culling per kind, one kernel interface, the binding budget.
- [the worker-mode façade plan](../superpowers/plans/2026-11-13-worker-facade.md), its answers (section 8): HTML overlays are the application's; labels and pins drawn in the engine come with vector rendering; `View.overlays` folds into vector rendering.
- [styling-runtime.md](styling-runtime.md): its output primitives (section 4.4) are this design's input contract; label collision is the runtime's (section 7, CS-1137); label drawing stays here.
- [content-source-seam.md](content-source-seam.md) and [its plan](../superpowers/plans/2026-11-21-content-source-seam.md), section 3.2: sources write `FeatureSink` rows; renderers register passes as render features in named slots (CS-848).
- [breps-and-geometry-queries.md](breps-and-geometry-queries.md), "Sequencing with the vector design": the vector design sets the shared curve, coverage and stroke contracts, with B-rep trims and edges as stated requirements.

## 1. Decisions at a glance

| Part                                                                               | Status                                       | Where                          |
| ---------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------ |
| One path, four kinds (points, strokes, fills, glyphs)                              | Designed here                                | Sections 3 and 4               |
| The styling runtime's primitives are the input; producers adapt to them            | Decided (CS-258 note)                        | Section 2                      |
| One kernel interface per kind: cull, style, expand, cover                          | Designed here                                | Section 3.3                    |
| Strokes: one stroke kernel for vectors, CAD line styles, edges and overlays        | Designed here                                | Section 4.2                    |
| Fills: triangulated by a job with `earcut`; coverage kernel for curves             | Decided (owner, 2026-11-24): Q3              | Sections 4.3 and 13            |
| Glyphs: drawn here; shaped, placed and collided by the styling runtime             | Decided (CS-1137; owner, 2026-11-24: Q2, Q4) | Sections 4.4 and 13            |
| Glyph method: the coverage kernel or a distance-field atlas                        | Open: a spike decides                        | Section 4.4, plan item CS-1333 |
| Slots and draw layers (CS-848, CS-1118)                                            | Designed here                                | Section 5                      |
| The `overlay` slot draws after tone mapping                                        | Decided (owner, 2026-11-24)                  | Section 5                      |
| Edges get the depth offset too                                                     | Decided (owner, 2026-11-24)                  | Sections 5 and 13              |
| The offset for edges is a same-feature depth mode                                  | Designed here                                | Sections 5 and 7               |
| Decals: CS-654's, not this design's                                                | Decided (owner, 2026-11-17)                  | Section 6                      |
| Draped vectors wait for CS-654's mechanism                                         | Decided (owner, 2026-11-24): Q1              | Sections 6 and 13              |
| 3D Tiles vector content is its own item, not CS-261's                              | Decided (owner, 2026-11-24): Q5              | Sections 12 and 13             |
| The runtime's Rust workspace lives at `cesium-runtime/` in this repository for now | Decided (owner, 2026-11-24): Q6              | Section 13                     |
| The runtime shapes with an OFL font and a permissive Rust crate                    | Decided (owner, 2026-11-24): Q7              | Section 13                     |
| `View.overlays` becomes strokes in the `overlay` slot                              | Decided (owner, 2026-11-13); mapped here     | Section 9                      |
| WebGL 2: vectors stay optional and declared; CPU forms named per stage             | Designed here                                | Section 10                     |

## 2. What the path takes in

The styling runtime's output primitives (styling-runtime.md, section 4.4) are the contract: `polyline`, `fill`, `glyphRun`, `mesh` and `instance`. Every row carries the feature's key and its style attributes (color, opacity, show, size, offset). This design draws the first three kinds itself, and points as well, which today's `PointSource` already draws. Section 4.4 has no point primitive; adding one is a proposal to the spec's open list (styling-runtime.md, section 12, item 12), not a decision. `mesh` and `instance` rows go to the paths that already draw meshes and instances (`DrawSink`), so extrusions, walls and models aren't redrawn here.

**The runtime isn't built** (styling-runtime.md, section 2: _checked_). Its first pieces are built as part of this project (section 13, Q2 and Q4). Until a piece exists, the producers below that don't need it write the same row layouts themselves, so nothing downstream changes when the runtime arrives. Glyph runs are the exception: they come only from the runtime.

| Producer                                                        | Writes                                                                    | Today                                                                                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FeatureSink` (GeoJSON, MVT, Esri feature services, PostGIS)    | points, polylines, fills, labels' text                                    | The sink is built (CS-847: _checked_, `source/types.ts`, `FeatureBatch`; `source/sinks.ts`); nothing draws its rows                                     |
| 3D Tiles vector content (`3DTILES_content_gltf_vector`)         | the same                                                                  | Not drawn; no code names it (_checked_). It is glTF content, so it arrives through the glTF path (`io/gltfParse.ts`)                                    |
| Legacy 3D Tiles 1.0 vector tiles (`vctr`) and `geom`            | the same                                                                  | Skipped by name (_checked_, `io/composite.ts`, `SKIPPED`: "deferred until the vector renderer"); not in this plan's items (proposed: plan item CS-1337) |
| `PointSource` (live tracks)                                     | points                                                                    | Built (_checked_, `src/vector/PointSource.ts`, `points.slang`)                                                                                          |
| glTF line primitives and `BENTLEY_materials_line_style`         | polylines over the mesh's own vertices                                    | One-pixel `line-list` draws in the opaque bundle (_checked_, `render/world/bundles.ts`, `opaqueLines`); no line style                                   |
| `EXT_mesh_primitive_edge_visibility`                            | polylines over the mesh's own vertices, some view-dependent (silhouettes) | Not drawn                                                                                                                                               |
| B-rep edges and sections                                        | curves: quadratic pieces, refined per view                                | A line pipeline draws exact edges (handbook's vector tab: _unverified_ against code)                                                                    |
| Generators: contours, items along a line, hatches (the runtime) | polylines, fills, glyph runs                                              | Not built                                                                                                                                               |
| `View.overlays` and app decorations                             | polylines, per view                                                       | One-pixel lines after tone mapping, one color for all (_checked_, `render/view/outputPasses.ts`, `overlay.slang`)                                       |
| Labels (the runtime's shaping and placement, CS-1137)           | glyph runs with candidate positions                                       | Not built                                                                                                                                               |

**What a `FeatureBatch` gives** (_checked_, `source/types.ts`): `geometry` (point, line, polygon or label), positions as float64 in EPSG:4979 (degrees, degrees, meters) or EPSG:4978, per-feature `offsets`, polygon `holes`, label `text`, property columns, the batch's feature IDs (`RowIdentity`), and `clamp`: `"none"`, `"terrain"` or `"all"`. Records are built from batches in a job (section 3.1), and the batch's `clamp` decides how a record meets the ground (section 6). `sinks.ts`'s header says the features' renderer half comes with CS-557; this design moves it to CS-261, which draws vector sources by its own done-when, and CS-261 updates that comment.

**Feature identity.** Every row carries the feature's key (styling-runtime.md, section 2, "What follows"). On the GPU a row holds a 32-bit row index into its record's feature table, and the table maps it to the stable ID (CS-815). Whether the GPU carries the key itself waits on CS-1081 (styling-runtime.md, section 12, item 8). Picks, state columns and labels all join on it.

## 3. The one path

### 3.1 Records

A **record** is one batch of one kind from one source chunk: a tile of a vector source, a glTF primitive's edges, a B-rep's edge set, a view's overlays. It is the unit of culling, upload, eviction and level of detail, as tiles are for meshes and as a point set is today (transforms-and-instancing.md: "culling is per record (tile), as vector renderers do").

```ts
interface VectorRecord {
  kind: "point" | "stroke" | "fill" | "glyph";
  anchor: AnchorHandle; // its reference frame, as PointSource's
  origin: Vec3; // float64 on the CPU; items are float32 meters from it
  items: ArenaRange; // its streams in the world's vertex arena
  features: FeatureTableRef; // row index -> stable ID, properties, state columns
  style: StyleHandle; // compiled per style and schema pair
  bounds: Sphere; // in the anchor's reference frame
  layer: DrawLayer; // CS-1118: layer, depth mode, order
  clamp: "none" | "terrain" | "all"; // the batch's; section 6
  viewMask?: number; // per-view content (overlays); draws already take one
}
```

**Precision bounds.** Positions are float32 meters from a float64 origin, as `PointSource` keeps them. A batch can span a continent (an untiled GeoJSON file, a long route, a view's overlays), so the job that builds records splits it:

- **Positions:** every item of a record lies within 100 km of the record's origin. float32's step there is under 1 cm.
- **Distance along a line:** a polyline is split into pieces of at most 16 km of length, and each piece's stored distances start at zero. float32's step there is at most about 1 mm. Each piece carries its own dash phase (section 3.2).
- **Splits keep joins whole.** A split, by extent or by length, repeats one vertex on each side of the cut, flagged as a neighbor only: it draws no segment, cap or join of its own, but the join at the cut reads it as vertex _i_ − 1 or _i_ + 2. So a line looks the same across a split.

A batch larger than that becomes several records. Records draw through the world's tables and arena, as every other draw does, so the precision scheme, the transform graph and curvilinear anchors apply unchanged.

### 3.2 Streams per kind

Each kind's items are pulled by index from the arena. No per-item instance entries and no per-item CPU work.

- **Points.** Today's layout (`PointSource.layout`): position, heading, and the source's properties.
- **Strokes.** A vertex stream of position (3 floats), distance in meters from the start of its piece (1 float, section 3.1), and its feature row (1 word). Each piece carries a dash phase (float64 on the CPU, reduced modulo the dash period before it is stored as float32), so the pattern runs on across pieces and records. Flag bits mark a piece's last vertex, a vertex where the source cut the line at a tile's edge (no cap or join there), and a repeated neighbor at a split (section 3.1). Segment _i_ joins vertex _i_ to _i_ + 1 unless _i_ is last. Curves (B-rep edges, generated arcs) are a second stream of quadratic pieces, three control points each, refined to segments by the cull (section 4.2).
- **Fills.** Triangles: a vertex stream (position, feature row) and an index stream. Fills drawn by the coverage kernel carry its bands and pieces in `coverage.slang`'s word format instead (_checked_, `shaders/coverage.slang`).
- **Glyphs.** Per label: anchor position, size, its feature row, its candidates' offsets, and for a label along a line a window of up to 16 vertices of the line, simplified, around its anchor (section 4.4). Per glyph: its label, its glyph in the font's table, and its offset and advance in em units. The runtime's collision kernel writes a per-label result stream each tick (shown, opacity, chosen candidate).

### 3.3 The kernel interface

CS-261 asks for "the point cull refactored so one kernel interface serves every kind". Today a vector style compiles to five WGSL functions that the point cull and the point stages call (`styleShow`, `styleSize`, `styleColor`, `styleShapeAt`, `styleOffset`: _checked_, `scene/PointCuller.ts`, `vector/VectorStyle.ts`), with its own bind group layouts (transforms-and-instancing.md: _checked_). The interface generalizes that into four stages per kind, with one shape for all:

1. **Cull** (compute, per view): per record, then per item. Frustum, distance, `show` at the feature rate, screen size. It writes the visible items into a compacted list, and their count into the record's draw arguments through `cullTables.slang`'s accessors, the draw-arguments seam (_checked_, `render/drawArguments.ts`; `test/seams.test.ts`). Each kind keeps its specialty here: points splat what's tiny (today's `splatBelow`); strokes refine curves and compute the distance along the line on screen for pixel dashes (section 4.2); glyphs read the collision kernel's result.
2. **Style** (vertex and fragment): the style stage writes the reserved `StyleOutputs` (color, opacity, show, size, offset: styling-runtime.md, section 9) and the kind's extras: a stroke's width, dash pattern, join, cap and casing; a fill's pattern; a glyph's halo; a point's shape. A custom shader runs after it and may override any of them (CS-1132).
3. **Expand** (vertex): `vertex_index` → (item, corner). Six vertices per point, per segment body, per join wedge and per glyph; three per fill triangle.
4. **Cover** (fragment): analytic coverage per kind. A point's shape, a stroke's distance from its centerline, a fill's or glyph's winding number by `coverage.slang`. Opaque marks write coverage as the sample mask, as points do today (_checked_, `VectorLayer.ts`: "the symbol's coverage is the sample mask"); translucent marks write it into alpha.

**Bounds and safety.** Every loop is bounded by a constant, every index clamped (AGENTS.md, "GPU safety"). A list's capacity is a declared constant; a kernel that drops items counts them, and the count is read later without a stall and reported on `Engine.errors` (CS-1138's rule, applied to the engine's own kernels too).

**The binding budget** ([gpu-limits-and-capacities.md](gpu-limits-and-capacities.md)). What broke before was storage buffers per stage: the point cull bound 13 in compute against Apple's 10 (_checked_, same note). So the budget is counted in storage buffers per stage, not groups. Every kind uses the same four groups, which is WebGPU's default `maxBindGroups`: the view, the world's tables and arena, the kind's lists, and one group for the style (its uniforms and its resources: dash patterns, symbol shapes and images, a font's glyph table). A custom shader's resources (CS-1132) go in the style group too, so neither a richer style nor a custom shader adds groups. The layouts' storage buffers per stage are counted against the `base` profile by a test in the first milestone, before any kind moves onto them.

**Where it runs.** The renderer half is a render feature (CS-848, section 5); the cull kernels, pixel dashes included, run in the per-view cull pass with the other cull kernels, since they need the view's camera. Per-tick work with no camera (state columns) runs through the per-tick compute hook (`World.addFrameCompute`: _checked_, styling-runtime.md, section 6), whose public status is still open there. The kinds' shaders live beside `points.slang`, in `src/vector/`.

**Model pools** (`vector/ModelPool.ts`) keep their own style functions: they draw meshes, not one of the four kinds. Whether they move onto the interface is for the `instance` primitive's work, later.

## 4. The kinds

### 4.1 Points

Today's path stays: `PointSource`, `VectorLayer`, `PointCuller`, the six-vertex expansion and compute splats (_checked_, `src/vector/`). CS-261 moves it onto the shared interface with no change a viewer can see, and makes `FeatureSink` point rows a second producer of it.

**Image marks** (pins, MVT sprites, Esri picture markers) are points whose shape is an image: an image rectangle in the point's streams (transforms-and-instancing.md: _checked_) into an atlas in the style's group, with coverage from the image's alpha. They need no text shaping, so they can land before labels (plan item CS-1330).

### 4.2 Strokes

One stroke kernel draws every line the engine draws: vector lines and polygon outlines, CAD line styles, mesh edges, B-rep edges, contours and overlays. That's the owner's "one line and point path" (cad-display-extensions.md).

- **Widths with units** (CS-1139): screen pixels, paper millimeters at a reference scale, and ground meters. Pixel widths expand in clip space; ground widths expand in the record's reference frame and are projected. A ground width under one pixel draws at one pixel with its coverage scaled down, so a far line fades instead of breaking up.
- **Joins and caps.** Miter (with a limit, then bevel), bevel and round joins; butt, square and round caps. Each segment's body is cut at the bisector with its neighbors (vertex pulling reads vertices _i_ − 1 and _i_ + 2 for free), and the join's wedge fills the outer side. For a turn θ between two segments (0 for a straight line, approaching 180 degrees at a hairpin) and width w, the inner cut reaches (w / 2)·tan(θ / 2) along each segment: nothing on a straight line, growing without bound toward a hairpin. It is clamped to the segment's length, so a short segment's body doesn't invert. Bodies and wedges then still overlap where segments are shorter than that reach, as dense lines at wide widths are.
- **Each translucent stroke draw blends once per pixel.** Opaque strokes are safe: overlaps write the same color through the sample mask. The scene's depth target is `depth32float`, with no stencil (_checked_, `scene/RenderContext.ts`), and `depth32float-stencil8` is an optional WebGPU feature, so the path can't rely on a stencil. On every WebGPU device a translucent stroke draw goes through a layer:
  - its strokes draw into an offscreen target with the `max` blend operation (premultiplied color, alpha from coverage times opacity);
  - the layer is 4× multisampled like the scene (_checked_, `RenderContext.ts`, `sampleCount: 4`), and each sample is depth-tested against the scene's multisampled depth, read as a texture;
  - a depth attachment of the layer's own, compared "less-equal" and written, keeps the nearest depth drawn, so equal-depth overlaps (a hairpin's body and wedge) both pass; a farther fragment drawn after a nearer one is rejected, so at an antialiased edge over another piece of the same stroke the nearer piece's coverage stands;
  - the layer then enters the translucent slot once, at that depth per pixel.

  Short segments, hairpins and a line that crosses itself all blend once. Two artifacts are stated: where two features of different colors overlap within one draw, `max` takes each channel's larger value; and the antialiased fringe where two pieces of one stroke overlap depends on draw order (a nearer fringe drawn first rejects a farther piece's full coverage there). A depth-only pre-draw into the layer would remove the second at the cost of another pass; V2 measures whether it's needed. A casing is its own draw, so it has its own layer and doesn't hide its stroke. On a device with `depth32float-stencil8`, a stencil test per draw is the cheaper form of the same rule, chosen by measurement in V2.
- **Tile edges.** A source that cuts lines at a tile's edge flags the cut vertex (section 3.2): no cap or join is drawn there, and each record is clipped to its tile's extent in the job, so the buffer a tile carries past its edge doesn't draw twice. Polygon outlines skip the segments that lie on the tile's edge. `FeatureBatch` has no field for cut vertices today (_checked_); CS-261 adds an optional one, with the tile's extent, to that experimental type.
- **Antialiasing.** Coverage from the fragment's distance to the stroke's edge, in pixels, from screen-space derivatives.
- **Dashes.** A pattern of on and off lengths, each with a unit. Ground dashes read the stored distance along the line plus the piece's phase. Pixel dashes need the distance along the line on screen, which changes with the camera: the per-view cull computes it as a prefix sum of projected segment lengths over **every** segment of the polyline, before culling compacts the list, with segments clipped at the near plane, so the dash phase doesn't jump as segments leave the view. A polyline split across records (section 3.1) carries its on-screen length from each record into the next: a second, short pass sums the records' totals in order, over at most a constant number of records per polyline (1,024 to start), so the phase doesn't jump at a record boundary either. The job keeps a longer polyline's records within that count by making them larger, up to the bounds of section 3.1. The scan runs in workgroups with a bounded number of passes, which caps a record's segments at a constant (65,536 to start; to be measured). The job splits a record that would exceed it, and a scan that meets more counts the excess on `Engine.errors`. `BENTLEY_materials_line_style`'s 16-bit pattern is a pixel dash pattern of this kind. MapLibre's `line-dasharray` is in multiples of the line's width, which is a pixel pattern scaled by the width.
- **Curves.** Quadratic pieces are refined to segments in the cull, by their screen-space error, up to a constant number per piece (32 to start; to be measured). The breps design already makes quadratic segments after placement with their error measured there (breps-and-geometry-queries.md, "Quadratic segments are made after placement": _checked_), so B-rep edges and sections arrive in that form. Snaps and measurements go back to the exact source.
- **Casing and halos.** A second stroke under the first, wider, from the same stream: one record, two draws.
- **Edge types** (CS-643). A geographic line is subdivided by its edge type when its record is built, to a chord tolerance in meters, so a long segment doesn't cut under the ellipsoid. Until CS-643 lands, the one edge type is straight in longitude and latitude, which is how GeoJSON reads its lines (RFC 7946, section 3.1.1: _unverified_ here). Geodesic and rhumb come with CS-643, shared with `/measure` and the geometry generators, as it asks.

### 4.3 Fills

- **Triangulated by a job** at load, with `earcut` (Q3): rings with holes, triangulated in longitude and latitude (or in a tangent plane for content in EPSG:4978), then placed. Rings that cross the antimeridian are split there first; a ring around a pole is triangulated in a tangent plane at the pole instead. Edges are subdivided by their edge type (section 4.2) before triangulating, and the triangles are subdivided after it, to the same chord tolerance, so a country-sized fill follows the ellipsoid rather than leaving it. The triangulator never has to insert interior points. It sits behind one function, so it could be swapped later.
- **The coverage kernel** for outlines made of curves and for small fills: CAD planar fills with arcs, B-rep planar faces, and glyphs. One quad per fill in its plane, its bands and pieces in `coverage.slang`'s format. A fill whose busiest band exceeds the kernel's cap (`MAX_BAND_PIECES`, 256: _checked_) is triangulated instead, as B-rep trims fall back to the CPU mesh today (_checked_, `coverage.slang`'s comment).
- **Outlines are strokes,** from the same rings, in their own record.
- **Extrusions and walls are meshes,** made by the geometry generators (CS-644, CS-645) and drawn by the mesh path. What the generators share with this path is the edge-type subdivision, the triangulator and the feature rows.

### 4.4 Glyphs and labels

**What's settled** (CS-1137, styling-runtime.md, section 7): text shaping and candidate positions on the CPU; per-tick collision and fading as a GPU kernel that reads the candidates and the camera; the CPU form of the whole thing under WebGL 2. A label carries its feature's key, so a label that straddles a tile edge is one label and a pick on it returns the feature. The owner's answers of 2026-11-24 (Q2, Q4) add: **no engine labels until the styling runtime shapes them**, and the runtime's first pieces, collision among them, are built as part of this project (plan, section 3, CS-1324 to CS-1328). **This design draws what the runtime's placement chose.**

- **Placement's output, drawing's input:** per label, shown or not, its opacity and its chosen candidate, written by the runtime's collision kernel each tick in buffers the viewer owns (styling-runtime.md, section 6). The glyph expansion reads it, so a label moves with the camera in the tick it's drawn, with no CPU round trip.
- **Point labels** place each glyph at the label's projected anchor plus its candidate's offset and its em offset times its size in pixels.
- **Labels along a line** carry their anchor as a distance along the line and a window of up to 16 vertices around it, computed with the candidates on the CPU by the runtime. The window comes from the line simplified to a tolerance tied to the tile's level (half a pixel at that level's resolution), and it covers the label's extent at the largest size it can show in that level's range, so dense road geometry (a vertex every pixel or two) still fits. Each tick the vertex stage places each glyph at the anchor's distance plus its em offset times its size, turned to meters by the view's meters per pixel at the anchor, by walking the window (a loop bounded by 16). So the glyphs keep their spacing in pixels at every zoom and follow a bending line. The collision kernel computes each label's extent with the same walk, hides a label that would leave its window, and flips one that would read upside down.
- **The glyph method** is open between two: the coverage kernel over each glyph's outline (resolution-independent, no atlas, shared with fills and trims, the method `coverage.slang` already cites: Lengyel, JCGT 2017), and a multi-channel distance-field atlas (cheap halos, an atlas per font and size range). Halos are the hard part for the first; sharp corners at large sizes for the second. A spike decides it (plan item CS-1333) by quality at 10 to 16 pixels, halos, and GPU time at a dense city's label count, on the Mac's Apple M-series GPU and on the NVIDIA RTX laptop GPU the handbook's measurements use. Until then the design assumes the coverage kernel, since it is built and shared.
- **The coverage contract doesn't depend on the spike.** `coverage.slang`'s words and winding test are fixed for fills and trims (section 8). CS-1333 decides only whether glyphs use them. If glyphs at density need a change to the bands, the words get a version, and trims keep reading the old one until they move.
- **The collision kernel is the runtime's,** an IR compute kernel with declared buffers that the viewer compiles for its backend (styling-runtime.md, section 6; CS-1131). It needs the IR's bounded loops and new ops, which are still open there (section 12, item 2; CS-1136); the plan's R items build the part of them it needs.
- **Occlusion.** The collision kernel reads the depth pyramid, so a label behind a hill hides (cad-display-extensions.md, "Occlusion feedback").

## 5. Where it draws

**A render feature** (CS-848). The vector path is one first-party `RenderFeature`, with a renderer half in the renderer tier and nothing GPU-typed in the producers. Its context reaches the GPU only through the seams (CS-972), and it declares, per kind, that it writes IDs, has a ray adapter (strokes and fills: yes, from their records; glyphs: no, picks only) and casts shadows (opaque 3D fills only).

**Slots and draw layers.** The slots are CS-848's: `opaque`, `translucent`, `ground`, `overlay`. Each record's draw layer (CS-1118: layer, depth mode, order) chooses one.

| Content                                        | Slot          | Depth mode                       |
| ---------------------------------------------- | ------------- | -------------------------------- |
| 3D strokes, fills, points and glyphs, opaque   | `opaque`      | test and write; writes IDs       |
| The same, translucent                          | `translucent` | test; joins the translucent sort |
| Edges on their own surface (CAD, B-rep)        | `opaque`      | same feature (below)             |
| Draped (CS-654's mechanism, once built)        | `ground`      | CS-654's                         |
| Screen overlays (`View.overlays`, decorations) | `overlay`     | no test                          |

**The `overlay` slot draws after tone mapping** (owner, 2026-11-24: "Overlay after tone mapping"), in display-referred color, as today's overlays do (_checked_, `outputPasses.ts`). content-source-seam.md lists it before the post slots without pinning it against tone mapping; this answer pins it after, so a post stage doesn't see overlays. It is part of CS-848's slot contract, which is public from alpha.1 (CS-841), so it goes into that contract before alpha.1.

**A same-feature depth mode for edges.** An edge lies on its own surface, so a plain depth test fights. The owner's rule (cad-display-extensions.md, 2026-11-08) reads: "The engine adds no general depth shift or tie-break. `BENTLEY_materials_planar_fill` is how content declares the order of coplanar faces, so any offset above applies only where a material asks for it." The owner extended it on 2026-11-24, asked whether edges and B-rep edges get the offset too: "Yes, edges too". So `EXT_mesh_primitive_edge_visibility` edges and B-rep edges get it, and coincident faces with no extension still get none.

- The mode passes an edge fragment where the plain depth test passes, **or** where it is no farther than the stored depth plus a tolerance in depth-buffer steps at that distance **and** the ID target holds the same feature. The first half keeps a wide edge's outer half at a silhouette, and its other side where two features share the edge; the second lets it win over its own surface.
- It reads the opaque pass's depth and IDs as textures, so edges draw in a pass after it. WebGPU doesn't allow one texture as an attachment and a binding in one pass, so that pass doesn't write the ID target: edges there write no IDs, and a pick on an edge returns the surface's feature under it, which is the same feature.
- 1.x does the same in kind for its thin edges: an edge pass into its own targets, then a composite that compares feature IDs and depth (_checked_, 1.x `@cesium/engine` 26.5.0, `EdgeDetectionPipelineStage.js`).
- The mode joins CS-1118's three (test, no test, write) as a fourth. CS-260 builds it, and B-rep edges (plan item CS-1336) use it.

**Picks.** Opaque marks write the ID target, so a pick returns the feature's stable ID. A translucent mark writes it where its coverage reaches 0.5, whatever its opacity. That departs from CS-832's rule for splats, which picks where opacity accumulated front to back reaches 0.5 (semantic-metadata-and-picking.md); under that rule a map fill at opacity 0.3 could never be picked, and faint fills are common on maps. This changes today's rule that points and billboards are skipped by the pick pass and picked from depth (_checked_, `bundles.ts`).

**Occlusion feedback** (cad-display-extensions.md): opaque 3D marks are occluders; screen-space and draped marks never are. Point splats must stop disabling the depth pyramid (the transform-graph plan, Task 12, fix 7).

**Shadows.** Opaque 3D fills cast them. Strokes, points and glyphs don't, by default; a style may ask for a stroke to cast (a power line), declared per record.

## 6. Draping, and the boundary with surface projection

The owner moved GeoJSON, MVT, Esri services and draping onto 3D Tiles and models to tier 1 for a host application's need (CS-279's note, 2026-11-24: CS-661, CS-557, CS-558 and CS-656, with CS-810). **Decals are CS-654's:** the owner moved draped decals out of CS-261 into one surface-projection design with classification and draping (CS-261's note, 2026-11-17). **Draped vectors wait for CS-654's mechanism** (owner, 2026-11-24, Q1: "B: wait for CS-654"). CS-654 chooses that mechanism from measurements. This design says what the vector path hands it.

**How a record meets the ground** follows the `FeatureBatch`'s `clamp` (_checked_, `source/types.ts`), named by intent, never by mechanism:

- `"none"`: heights as given, in 3D.
- `"terrain"`: strokes and fills on the terrain at every pixel; points and labels at their anchor's terrain height, as `PointSource` clamps today.
- `"all"`: the same on everything drawn, tilesets and models included.

A style may instead ask for a stroke's vertices to be clamped one by one, for a line in 3D that follows the ground loosely (a track seen from the side); that's a stroke style, not a `clamp` value.

**Until CS-654's mechanism is built,** CS-261 draws no stroke or fill whose batch says `clamp: "terrain"` or `"all"`, and reports that once per layer on `Engine.errors`, naming the layer and saying draping waits for the surface projection. Points and labels in those batches clamp as `PointSource` does. Drawing them at their given heights instead would put most GeoJSON (longitude and latitude, height zero) under the terrain, where it looks like missing data and hides that it is. Not drawing and saying so is honest, and it is one branch to remove when the mechanism lands.

**What the path hands a draping mechanism.** For a draped record: its bounds, its items in the record's plane (the tile's projection), and its coverage functions: a stroke's distance to its centerline and a fill's winding number, both evaluable at any point of that plane. A mechanism that draws into a texture evaluates them per texel; one that projects from depth evaluates them per pixel at the ground point it reconstructs. The functions are the same, so the path doesn't constrain CS-654's choice.

**CS-654's answer** ([surface-projection.md](surface-projection.md), sections 4.4 and 5.1): the record's plane for draped records is the gnomonic plane tangent to the ellipsoid at the record's origin, not the tile's projection; and a draped fill is its triangles with the signed distances to their edges and outline bits, the winding number being the later per-record form. The mechanism is a projection buffer resolved per pixel from the depth prepass.

## 7. CAD display extensions on the path

What each extension carries, _checked_ against 1.x (`@cesium/engine` 26.5.0, `GltfLoader.js`, `ModelComponents.js`, `EdgeVisibilityPipelineStage.js`):

| Extension                            | Fields                                                                                                                           | On this path                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BENTLEY_materials_line_style`       | `width` (a positive whole number of pixels), `pattern` (16 bits)                                                                 | A stroke style: pixel width and a pixel dash pattern. It's a style, so a style expression's stroke can override it, as the owner asked                                                                           |
| `BENTLEY_materials_point_style`      | `diameter` (a positive whole number of pixels)                                                                                   | A point style's size in pixels                                                                                                                                                                                   |
| `EXT_mesh_primitive_edge_visibility` | 2 bits per triangle edge (hidden, silhouette, hard, repeated hard), `silhouetteNormals`, `lineStrings`, an edge material's color | Stroke records over the mesh's own vertices. Silhouette edges are tested in the cull per view from their two faces' normals; hard edges always draw. All use the same-feature depth mode (section 5)             |
| `BENTLEY_materials_planar_fill`      | `wireframeFill` (none, always, toggle), `backgroundFill`, `behind`                                                               | `behind` orders a fill under coplanar geometry of the same feature through the ID target, in a pass after opaque. `backgroundFill` takes the view's background color. `wireframeFill` waits for a wireframe mode |

**Planar fill with translucency.** The cad note asks to check that the ID approach holds with translucency. In the opaque slot it does, through the same-feature test. In the translucent slot, coplanar fragments of one feature tie in depth; the translucent sort breaks the tie by the record's declared order, so `behind` sorts first. That is CS-260's to test, with asset 4665927 once its license is checked.

**No general depth shift** (owner, 2026-11-08). Coincident faces with no extension still fight, in 2.0 as in 1.x.

## 8. B-rep edges and trims

The breps design waits on this one for "the shared curve, coverage and stroke contracts" (breps-and-geometry-queries.md, "Sequencing with the vector design"; CS-309). They are:

- **Curves:** quadratic pieces in the record's reference frame, made after placement with their error measured there, refined to segments per view in the cull (section 4.2). The exact source is kept for snaps and measurement.
- **Coverage:** `coverage.slang`'s words and its winding test, as built for trims, with fills and glyphs as its next users. Its cap and its fallback stay.
- **Strokes:** the stroke kernel, with B-rep edges as stroke records in the same-feature depth mode. Edge styles come from `BENTLEY_materials_line_style` or a style, like any stroke.

## 9. `View.overlays` folds in

Today (_checked_, `scene/View.ts`, `render/view/outputPasses.ts`, `shaders/overlay.slang`): a view holds a list of Earth-fixed float64 segment pairs; they're made camera-relative on the CPU each tick, drawn one pixel wide in one color (the first overlay's), with no depth test, after tone mapping. `ViewLink` uses it for a linked view's footprint.

**On the path:** each overlay is a stroke record limited to its view (`viewMask`), in the `overlay` slot (after tone mapping, section 5), depth mode "no test", display-referred color, with a width in pixels. Until CS-848's slots land, CS-261 draws these records in today's overlay pass. Each overlay keeps its own color. Positions stay float64 on the CPU and are made relative to the record's origin, as every record's are. An overlay that changes every tick is a transient batch, whose churn cost CS-264's note asks to measure.

**The API.** `View.overlays` stays, as a thin adapter onto stroke records, until the public API review (CS-102) names its replacement. That's a call made here, reversible.

## 10. WebGL 2

Vectors and labels are optional and declared on the WebGL 2 renderer (_checked_, the WebGL 2 renderer plan, "Vectors and labels: Optional"). When it supports them, each stage has a CPU form:

- **Cull:** per record on the CPU, not per item. Items outside the view are drawn and clipped.
- **Expand and cover:** vertex pulling from data textures (`texelFetch`). The WebGL 2 plan reads per-draw data and feature tables that way, while mesh vertices go through vertex arrays; the vector kinds would read their streams as it reads tables. The coverage kernel reads its bands from a data texture.
- **Pixel dashes:** without compute there's no per-tick prefix sum. Dashes then use the stored ground distance, scaled by the view's meters per pixel at the record's anchor, so they're steady along a line and right in size near the anchor. That's a stated difference.
- **Translucent strokes:** `DEPTH32F_STENCIL8` is core in WebGL 2, so the stencil form of "blend once per draw" is always available there, and no layer is needed. Advanced translucency (per-pixel lists) is optional on that renderer, so translucent strokes sort with the other translucent draws by record.
- **Edges on their own surface:** reading the depth and IDs that are attached is a feedback loop in WebGL 2, so the same-feature mode reads copies of them, made after the opaque pass.
- **Labels:** the runtime's CPU form of placement and collision, one tick behind (CS-1137, CS-1135).

## 11. Sources, jobs and worker mode

- **Records are built from sinks** on the engine's thread or in jobs, never from per-feature objects on the page. A tile of a vector source is a record per kind (or several, by section 3.1's bounds); the tile tree's selection is the records' level of detail.
- **MVT** decodes on Jobs into `FeatureBatch` rows in EPSG:4979 (CS-557), with the cut vertices at tile edges flagged (section 4.2). Records are built from those positions.
- **Styles bind** to a source's schema (content-source-seam.md, "How styling binds"). Today's `VectorStyle` grows `lines` and `polygons` fields for CS-261; moving it onto Cesium IR is CS-1232 (proposed), and a language of our own is CS-1140's. This design adds no language decisions.
- **Worker mode** (the façade plan): application polylines are commands, and the engine builds records on its own thread.

## 12. The first increment: what CS-261 must draw

GeoJSON (CS-661), MVT (CS-557) and Esri services (CS-558) are tier 1 for a host application's maps (CS-279's note, 2026-11-24). This is the smallest set that lets them load and show at their given heights. Everything else is a later item (plan, section 3).

**CS-261 draws:**

- **The kernel interface,** with today's points moved onto it and no visible change (the item's own done-when).
- **Records from `FeatureBatch` rows** (CS-847's sink, already built), with the features' renderer half that `sinks.ts` assigned to CS-557, split by section 3.1's precision bounds.
- **Points** from those rows: circle and square marks with fill, outline and size in pixels, `show` and `filter`. Absolute heights or clamped, as `PointSource` clamps.
- **Strokes:** width in pixels or meters, color, opacity, miter, bevel and round joins, butt, round and square caps, antialiased, each translucent stroke draw blending once per pixel, no caps at tile cuts, in 3D at given heights. Geographic lines subdivided to a chord tolerance. No dashes yet.
- **Fills:** color and opacity, with holes, triangulated by `earcut` in a job, following the ellipsoid. Outlines as strokes, skipping tile edges.
- **Draped strokes and fills not drawn yet,** and said so once per layer (section 6).
- **Picks** that return the feature's stable ID and properties (CS-815), for strokes, fills and points.
- **`View.overlays`** on the stroke path (section 9). It's small, and it proves the path on a first-party user.

**Not in CS-261:** `3DTILES_content_gltf_vector` (owner, 2026-11-24, Q5: plan item CS-1331), dashes and patterns (CS-1329), image marks (CS-1330), labels and text (CS-259, after the runtime's first pieces), curves (CS-309), CAD extensions (CS-260), extrusions (CS-644, CS-645), draping (CS-654's mechanism, built for vectors by plan item CS-1334), decals (CS-654), draping on tilesets and models (CS-654, CS-656), legacy `vctr` and `geom` tiles (not in this plan's items; plan item CS-1337 is proposed for them), and moving the path into a render feature (CS-1332, once CS-848 lands).

**What the map items wait on now** (as filed on main on 2026-11-24):

- **CS-661** (GeoJSON) can land on CS-261 for features with heights. The recommendation for its default: GeoJSON without heights loads as `clamp: "terrain"`, so it is reported and not drawn until CS-1335, rather than drawn at height zero under the terrain and changed later. GeoJSON on terrain, which is most GeoJSON, needs the item that builds CS-654's mechanism for vectors (plan item CS-1334). No such item exists yet, and CS-654 alone isn't enough, since it is a design. The plan proposes CS-1334 and splits GeoJSON on terrain into its own item (CS-1335), so CS-661 can land flat.
- **CS-557** (MVT) needs CS-261 and CS-1334 for its terrain draping, and the seam items it already had. It does not need CS-259: by the owner's release change of 2026-11-24 ("the beta is for fixing bugs, feature complete should be through the alpha releases"), MVT stays in alpha.1 and draws without labels, and the test that a label straddling a tile edge appears once moved to CS-259 (alpha.3).
- **CS-558** (Esri services) needed CS-557. Its done-when (map and tile services as imagery, feature services into `FeatureSink`, I3S, elevation) draws nothing MVT brings, labels included: its feature services draw on CS-261. So, by the chief of staff's call of 2026-11-24 (reversible), CS-558 needs CS-261 in place of CS-557, and CS-1334 for feature services on terrain, which mostly carry no heights, as GeoJSON doesn't.
- **CS-654** gets section 6's hand-over: `clamp` by intent, and coverage functions evaluable per point.

## 13. The owner's answers (2026-11-24)

Each question was checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) before it was asked. The answers, as given:

- **Q1. The first draping for maps.** Decided (owner, 2026-11-24). Answer: "B: wait for CS-654". Draped vectors wait for CS-654's mechanism; there is no interim draping. Section 6 says what CS-261 does meanwhile.
- **Q2. Text shaping and a default font, before the styling runtime exists.** Decided (owner, 2026-11-24). Answer: "no labels until styling runtime, which we'll build the beginnings of as part of this project". There is no interim shaper and no interim font. The runtime's first pieces are items in this plan (section 3, the R items). Q7 settles the font and the shaping library.
- **Q3. Polygon triangulation.** Decided (owner, 2026-11-24). Answer: "A: add earcut (Recommended)". `earcut` becomes a dependency of `@cesium/core`, pinned at the lockfile's `earcut@3.0.2`, under its ISC license, with the dependency check in CS-261's fill step.
- **Q4. Asked after the Q2 answer: "Is collision one of those beginnings?"** Decided (owner, 2026-11-24). Answer: "Yes, a runtime GPU kernel (Recommended)". Collision is the runtime's GPU kernel, as CS-1137 plans, built as one of the runtime's first pieces, not as a stopgap (section 4.4).
- **Q5. Split 3D Tiles vector content out of CS-261.** Decided (owner, 2026-11-24). Answer: "A: split it out (Recommended)". CS-1331 is its own item, needing CS-261 and CS-554. CS-261's scope drops `3DTILES_content_gltf_vector`.
- **Q6. Where the runtime's Rust workspace lives, and its name.** Decided (owner, 2026-11-24). The owner first said "i haven't created one yet, can it live in this repo temporarily until we move it out?", then "at the root is right, but i think it needs a name for the directory that will eventually become the new repo name", and chose "cesium-runtime (Recommended)". The workspace lives at `cesium-runtime/` in this repository's root for now, and moves out later to its own repository, `cesium-runtime`. It stays self-contained so the move stays cheap: nothing in `packages/` imports its source, and 2.0 uses only its built WebAssembly package. CI gains a Rust toolchain and a WebAssembly build step. This supersedes "outside 2.0's monorepo" from CS-1129 A until the move.
- **Q7. The font and the shaping library.** Decided (owner, 2026-11-24). Answer: "OFL font, permissive crate (Recommended)". A font under the SIL Open Font License, and a Rust shaping crate under a permissive license such as MIT or Apache-2.0. Each is checked for license, maintenance and security before it's added, and the shaping item's report names both for the owner's review.

Asked after the outside check of 2026-11-24:

- **Edges and the depth offset.** Decided (owner, 2026-11-24). Answer: "Yes, edges too (Recommended)". Section 5 records it beside the 2026-11-08 rule.
- **The overlay slot.** Decided (owner, 2026-11-24). Answer: "Overlay after tone mapping (Recommended)". Section 5 records it, for CS-848's slot contract before alpha.1.

## 14. Risks

- **The binding budget.** The four groups' storage buffers per stage must fit `base`. If they don't, a kind's lists move into the world's tables. The first milestone counts them before anything moves.
- **Layers for translucent strokes.** Blending each translucent stroke draw once costs an offscreen layer per draw (section 4.2). If many translucent stroke draws share a view, the layers' memory and passes add up; V2 measures it, and draws that share a style can share a layer.
- **Label density.** Thousands of labels with a coverage test per pixel per glyph may cost more than an atlas. The CS-1333 spike measures it, and "can't tell" is an honest result on one GPU.
- **Labels wait on the runtime.** Engine labels, and the tile-edge label test now in CS-259, need the runtime's workspace, shaping, candidates and collision kernel, and the IR's bounded loops. That is a longer chain than the drawing path. The drawing side (glyph expansion, the result stream) is designed so the runtime's output plugs in without changing it.

## 15. Items this affects

- **CS-261:** cut as section 12 says; `3DTILES_content_gltf_vector` moves to CS-1331 (Q5).
- **CS-259:** needs CS-261, CS-1333 and the runtime's first pieces (plan items CS-1324, CS-1326, CS-1327); draws glyphs from the runtime's results. Pins can land first, as CS-1330.
- **CS-260:** CAD extensions per section 7. Builds the same-feature depth mode, so it needs CS-1118.
- **CS-309:** the contracts in section 8. Its trims need only CS-261. Its edges need CS-260's same-feature depth mode, so the plan proposes them as their own item (CS-1336).
- **CS-557:** needs CS-1334 for draping on terrain; its labels come with CS-259, not before it.
- **CS-558:** needs CS-261, and CS-1334 for terrain, in place of CS-557 (section 12).
- **CS-661:** lands flat on CS-261; GeoJSON on terrain becomes CS-1335.
- **CS-644:** shares edge types, triangulation and feature rows (section 4.3).
- **CS-654:** section 6's hand-over.
- **CS-848:** the `overlay` slot after tone mapping, in its contract before alpha.1.
- **CS-1118:** a fourth depth mode, "same feature" (section 5).
- **CS-264:** overlays as transient stroke records (section 9).
