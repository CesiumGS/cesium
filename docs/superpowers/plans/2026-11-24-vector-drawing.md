# Vector drawing: plan

**Status (2026-11-24):** written for CS-258 and reworked with the owner's answers of 2026-11-24. Nothing is built. It cuts CS-261 small, orders CS-259, CS-260 and CS-309 behind it, and names the new items, filed on main as proposals: the vector path's next steps (CS-1329 to CS-1337) and the styling runtime's first pieces (CS-1324 to CS-1328).

**Goal:** one drawing path for points, strokes, fills and glyphs, shared by vector sources, CAD display styles, B-rep edges and the engine's overlays, so GeoJSON, MVT and Esri feature services can load and show on it; and the styling runtime's first pieces, which engine labels wait on.

**Design:** [vector-drawing.md](../../design/vector-drawing.md). Read its "Decisions at a glance", "The first increment" and "The owner's answers" before this.

**Sources:**

- The owner's calls: [CAD display extensions](../../design/cad-display-extensions.md) (2026-11-08), the worker-mode façade's answers ([2026-11-13-worker-facade.md](2026-11-13-worker-facade.md), section 8), [the release plan](../../decisions/2026-11-17-release-plan-and-parity.md), CS-261's note of 2026-11-17 (decals to CS-654), CS-279's note of 2026-11-24 (the map items in tier 1), CS-1137, CS-1118, CS-972, and the answers of 2026-11-24 recorded in the design's section 13.
- The contracts it sits on: [styling-runtime.md](../../design/styling-runtime.md), sections 4 to 7 (the IR, the plan format, viewer inputs, output primitives, kernels and labels); [content-source-seam.md](../../design/content-source-seam.md) and [its plan](2026-11-21-content-source-seam.md), section 3.2 (render features); CS-847's `FeatureSink` (`packages/core/src/source/types.ts`).
- The code read: main at `945cdd9764`.

## 1. Decisions

**Decided (owner, 2026-11-24)**, each answer as given (the design's section 13 has the questions):

| Question                                                   | Answer, as given                                                                                                                                                                                                                                            | What it changes here                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1. The first draping for maps                             | "B: wait for CS-654"                                                                                                                                                                                                                                        | No interim draping. CS-1334 builds CS-654's mechanism for vectors, once chosen                                                                                                                                                            |
| Q2. Text shaping and a default font                        | "no labels until styling runtime, which we'll build the beginnings of as part of this project"                                                                                                                                                              | No interim shaper or font. The R items are the runtime's first pieces                                                                                                                                                                     |
| Q3. Polygon triangulation                                  | "A: add earcut (Recommended)"                                                                                                                                                                                                                               | V3 adds `earcut@3.0.2` to `@cesium/core`                                                                                                                                                                                                  |
| Q4. "Is collision one of those beginnings?"                | "Yes, a runtime GPU kernel (Recommended)"                                                                                                                                                                                                                   | CS-1327 builds collision as the runtime's GPU kernel                                                                                                                                                                                      |
| Q5. 3D Tiles vector content out of CS-261                  | "A: split it out (Recommended)"                                                                                                                                                                                                                             | CS-1331 is its own item; CS-261's scope drops it                                                                                                                                                                                          |
| Edges and the depth offset                                 | "Yes, edges too (Recommended)"                                                                                                                                                                                                                              | CS-260 builds the same-feature depth mode for edges                                                                                                                                                                                       |
| The overlay slot                                           | "Overlay after tone mapping (Recommended)"                                                                                                                                                                                                                  | CS-848's slot contract pins it, before alpha.1                                                                                                                                                                                            |
| Q6. Where the runtime's Rust workspace lives, and its name | "i haven't created one yet, can it live in this repo temporarily until we move it out?", then "at the root is right, but i think it needs a name for the directory that will eventually become the new repo name", and chose "cesium-runtime (Recommended)" | The workspace is `cesium-runtime/` at this repository's root for now and moves out later to its own repository, `cesium-runtime`. CS-1324 builds it there                                                                                 |
| Q7. The font and the shaping library                       | "OFL font, permissive crate (Recommended)"                                                                                                                                                                                                                  | A font under the SIL Open Font License and a Rust shaping crate under a permissive license such as MIT or Apache-2.0, each checked (license, maintenance, security) before it's added. CS-1326's report names both for the owner's review |

**Also decided, as a call (the chief of staff, reversible):** CS-558 (Esri services) needs CS-261, and CS-1334 for feature services on terrain, instead of CS-557. CS-1337 is filed as a proposal, for the owner to decide with the others.

**The workspace stays self-contained so the move stays cheap.** Nothing in `packages/` imports its source; 2.0 uses only its built WebAssembly package. This supersedes "outside 2.0's monorepo" (CS-1129, A) until the move.

## 2. Order

- **First:** CS-261, in five steps (V1 to V5). It needs only CS-258: it starts on the point path's existing passes and today's overlay pass.
- **On CS-261, in parallel:** CS-1329, CS-1330, CS-1331 and CS-1337 (also on CS-554), CS-1332 (once CS-848 lands), CS-309 (trims), and the CS-1333 spike (which needs only this design).
- **Then:** CS-260 (CAD extensions, on CS-1329 and CS-1118); CS-1336 (B-rep edges) after it and CS-309, since CS-260 builds the same-feature depth mode.
- **The runtime's first pieces, in their own line:** CS-1324, then CS-1325 and CS-1326, then CS-1327, then CS-1328. CS-1208 moves `FORMAT.md` and the conformance vectors into CS-1324's IR crate, and CS-1325 builds on it.
  - **What is on alpha.1's path** (the owner's release change, 2026-11-24: "the beta is for fixing bugs, feature complete should be through the alpha releases"): CS-1324 and CS-1208 are planned, on purpose, through milestone CS-1342, which CS-530 needs. CS-1205 and CS-1206 are planned and needed by CS-102 (alpha.2). CS-1325 to CS-1328 and CS-1333 stay proposals, off alpha.1's path.
- **Labels:** CS-259 on CS-261, CS-1333, CS-1326 and CS-1327.
- **Draping:** CS-1334 once CS-654 has chosen its mechanism; CS-1335 (GeoJSON on terrain) on CS-1334.
- **Waiting on these:** CS-661 on CS-261 alone, flat; CS-557 on CS-261 and CS-1334 and the seam items it already had, not on CS-259 (the owner's release change, 2026-11-24: MVT stays in alpha.1 and draws without labels); CS-558 on CS-261, and CS-1334 for feature services on terrain, instead of CS-557 (the chief of staff's call, section 1).

## 3. Milestones

Per the cost rules: Sonnet by default, Opus for V1 (the kernel interface and the binding budget), CS-1333 (a decision tool), CS-1324 (a new workspace) and CS-1327 (the collision kernel). Each runs typecheck, eslint and prettier on its files, `npm run shaders:check` for any Slang change, reads the Metal output of a changed kernel (`node scripts/dumpMsl.mjs`) before its first browser run, and `npm run surface` when it changes an entry point. The fake device (`test/fakeGpu.ts`) records commands and draws nothing, so pixel results are tested on CPU twins of the kernels (as `trimCovers` is the twin of the trim coverage) and on Dyno lab cases, never on the fake device. The full suite runs once at the end of each item. Rendering changes run the parity suites through Dyno, on the executor's own server, against the previous commit and a base commit, under the gpu lock. No durations: order and dependencies only.

| #       | Milestone                                                                                                                                          | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Done when | Needs                             |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------- |
| CS-261  | **Wide lines and polygons on one path**, cut as the design's section 12 says. Steps V1 to V5 below.                                                | `packages/core/src/vector/**` (new `strokes.slang` and `fills.slang` beside `points.slang`), `packages/core/src/source/types.ts` and `sinks.ts`, `packages/core/src/scene/PointCuller.ts`, `packages/core/src/shaders/pointCull.slang`, `packages/core/src/render/view/outputPasses.ts`, `packages/core/src/shaders/overlay.slang`, `packages/core/src/scene/View.ts`, `packages/core/package.json`, `pnpm-lock.yaml`, `api/surface.txt`, `test/`, `lab/` | See 3.1   | CS-258                            |
| CS-1329 | **Dashes and casing:** ground and pixel dash patterns, and a casing stroke under a stroke.                                                         | `packages/core/src/vector/**`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                                            | See 3.2   | CS-261                            |
| CS-1330 | **Image marks:** pins, sprites and picture markers as points with an image shape.                                                                  | `packages/core/src/vector/**`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                                            | See 3.3   | CS-261                            |
| CS-1331 | **3D Tiles vector content** (`3DTILES_content_gltf_vector`) through the path.                                                                      | `packages/core/src/io/gltfParse.ts`, `packages/core/src/tiles/` (the tiles module's content decode), `packages/core/src/vector/**`, `test/`                                                                                                                                                                                                                                                                                                               | See 3.4   | CS-261, CS-554                    |
| CS-1332 | **The vector path as a render feature,** in CS-848's slots, declaring IDs, rays and shadows per kind, through the seams only.                      | `packages/core/src/vector/**`, `packages/core/src/render/features/**`, `test/seams.test.ts`                                                                                                                                                                                                                                                                                                                                                               | See 3.5   | CS-261, CS-848, CS-972            |
| CS-1333 | **Spike: glyphs by the coverage kernel or a distance-field atlas.** A decision tool, per the spike rules.                                          | `spikes/` only                                                                                                                                                                                                                                                                                                                                                                                                                                            | See 3.6   | CS-258                            |
| CS-1334 | **Vector strokes and fills draped on terrain, through CS-654's chosen mechanism.** Built from CS-654's choice; CS-654's plan may file it instead.  | `packages/core/src/vector/**`, CS-654's mechanism's files, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                | See 3.7   | CS-654, CS-261                    |
| CS-1335 | **GeoJSON draped on terrain,** split from CS-661 so CS-661 can land flat.                                                                          | the GeoJSON source's module, `test/`                                                                                                                                                                                                                                                                                                                                                                                                                      | See 3.8   | CS-661, CS-1334                   |
| CS-1324 | **The styling runtime's Rust workspace and its WebAssembly package,** loaded into 2.0's worker pool as job types.                                  | `cesium-runtime/` (the workspace and its WebAssembly package), the CI workflow; in 2.0: `packages/core/src/io/` (job types by module URL), `package.json`                                                                                                                                                                                                                                                                                                 | See 3.9   | none                              |
| CS-1325 | **The IR crate grows what a GPU kernel needs:** bounded loops, the item rate, and a GPU-kernel stage in the plan format, with conformance vectors. | the workspace's IR crate; in 2.0: `packages/core/src/ir/` (the WGSL emitter for compute), `test/`                                                                                                                                                                                                                                                                                                                                                         | See 3.10  | CS-1324, CS-1208                  |
| CS-1326 | **Text shaping and label candidates as runtime jobs,** on the CPU, writing `glyphRun` rows.                                                        | the workspace's runtime crate; in 2.0: `packages/core/src/vector/**` (the rows' consumer), `test/`                                                                                                                                                                                                                                                                                                                                                        | See 3.11  | CS-1324                           |
| CS-1327 | **Label collision and fading as the runtime's GPU kernel,** against `GpuKernel`'s declared buffers, compiled and run by 2.0.                       | the workspace's runtime crate; in 2.0: `packages/core/src/ir/`, `packages/core/src/vector/**`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                            | See 3.12  | CS-1325, CS-1326, CS-1206         |
| CS-1328 | **The WebGL 2 CPU form of label collision,** as runtime jobs.                                                                                      | the workspace's runtime crate; in 2.0: the WebGL 2 renderer's vector support, `test/`                                                                                                                                                                                                                                                                                                                                                                     | See 3.13  | CS-1327                           |
| CS-259  | **Labels drawn in the engine,** from the runtime's glyph runs and collision results.                                                               | `packages/core/src/vector/**` (new `glyphs.slang`), `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                       | See 3.14  | CS-261, CS-1333, CS-1326, CS-1327 |
| CS-260  | **CAD display extensions** on the path, and the same-feature depth mode.                                                                           | `packages/core/src/io/gltfParse.ts`, `packages/core/src/vector/**`, `packages/core/src/render/world/bundles.ts` (retiring `opaqueLines`), `test/`, `lab/`                                                                                                                                                                                                                                                                                                 | See 3.15  | CS-261, CS-1329, CS-1118          |
| CS-309  | **B-rep trims on the shared coverage contract.**                                                                                                   | `packages/core/src/brep/**`, `packages/core/src/scene/world/brep.ts`, `packages/core/src/shaders/coverage.slang`, `test/`                                                                                                                                                                                                                                                                                                                                 | See 3.16  | CS-261                            |
| CS-1336 | **B-rep edges and sections on the stroke path,** split from CS-309 so its trims don't wait on CS-260.                                              | `packages/core/src/brep/**`, `packages/core/src/scene/world/brep.ts`, `packages/core/src/vector/strokes.slang`, `test/`                                                                                                                                                                                                                                                                                                                                   | See 3.17  | CS-260, CS-309                    |
| CS-1337 | **Legacy 3D Tiles 1.0 vector and geometry tiles** (`vctr`, `geom`) through the path, for 1.x's coverage at beta.1.                                 | `packages/core/src/io/composite.ts`, `packages/core/src/tiles/`, `packages/core/src/vector/**`, `test/`                                                                                                                                                                                                                                                                                                                                                   | See 3.18  | CS-261, CS-554                    |

### 3.1 CS-261, wide lines and polygons on one path

- **V1, the kernel interface.** The four stages (cull, style, expand, cover) with one bind group shape for every kind. A test counts the layouts' storage buffers per stage against the `base` profile before anything moves. Today's points move onto it. The point parity suites and the `tracks` suite give the same results as the previous commit.
- **V2, strokes.** Stroke records and `strokes.slang`: widths in pixels and meters (a ground width under a pixel draws at one pixel, faded), miter (with a limit), bevel and round joins, butt, round and square caps, coverage antialiasing, and each translucent stroke draw blending once per pixel through its layer (the design's section 4.2), with the stencil form measured where `depth32float-stencil8` exists. A CPU twin of the stroke's coverage tests: the inner cut's reach is (w / 2)·tan(θ / 2), zero on a straight line; a hairpin made of segments shorter than that reach; a miter beyond its limit becoming a bevel; and a cut vertex drawing no cap. A Dyno lab case shows a translucent hairpin blended once and a translucent cased stroke with its center line, against the previous commit.
- **V3, fills.** Rings with holes triangulated by `earcut` in a job, behind one function: split at the antimeridian, with edges subdivided before and triangles after, to a chord tolerance, so the fill follows the ellipsoid. A ring around a pole is triangulated in a tangent plane at the pole. Outlines as stroke records that skip tile edges.
  - `earcut@3.0.2`, the version the lockfile already holds, becomes a dependency of `@cesium/core`, pinned. Its license is ISC, stated in the commit message and the changeset. The commit's dependency check: a frozen install from the updated lockfile, the import-boundary test, the packed-set test (`test/packedSet.test.ts`), and `scripts/checkBundle.mjs` for its size in the bundle.
  - Tests: a ring with two holes; a degenerate (zero-area) ring and a ring clipped at a tile edge, from a recorded MVT tile; a fill the size of a large country stays within its chord tolerance of the ellipsoid; a ring across the antimeridian and one around a pole.
- **V4, records from `FeatureBatch` rows, and picks.** An in-memory source puts points, lines and polygons into CS-847's `FeatureSink`; the path builds records from them, split by the design's precision bounds (positions within 100 km of a record's origin, pieces of at most 16 km of length, one neighbor vertex repeated on each side of a split), styles them through `VectorStyle`'s new `lines` and `polygons` fields, and a pick on each kind returns the feature's stable ID and properties (CS-815), tested in a Dyno lab case. A test splits a 3,000 km line and checks its positions, its joins at each split (the same as unsplit) and its dash phase across the pieces. `FeatureBatch` gains an optional cut-vertex field and tile extent; `sinks.ts`'s header names CS-261 as the features' renderer half. `npm run surface` is run and `api/surface.txt` committed, since `FeatureBatch` is exported.
- **Draped batches.** A stroke or fill whose batch says `clamp: "terrain"` or `"all"` isn't drawn, and `Engine.errors` says so once per layer, naming the layer; a test checks both. Points in such batches clamp as `PointSource` does.
- **V5, `View.overlays` on the stroke path.** Each overlay a stroke record limited to its view, drawn in today's overlay pass after tone mapping, no depth test, its own color and a width in pixels. `View.overlays` stays as an adapter. The linked-view footprint looks the same, checked by the parity suite that shows it.
- Every loop bounded by a constant and every index clamped; a list that overflows counts what it dropped, and the count reaches `Engine.errors`. A test overflows one.
- The handbook's vector tab says what's built.
- **Scope note in CS-261's item file** (filed): "2026-11-24, the owner (Q5, 'A: split it out'): `3DTILES_content_gltf_vector` moves to CS-1331; this item draws vector sources and vector features without it."

### 3.2 CS-1329, dashes and casing

- Ground dashes from the stored distance along the line plus the piece's phase. Pixel dashes from a prefix sum of projected segment lengths over every segment of a polyline, before compaction, clipped at the near plane, in the per-view cull, in a bounded number of workgroup passes that caps a record's segments at a constant (65,536 to start); the job splits a longer record, and excess is counted on `Engine.errors`. A CPU twin checks a pattern's period on screen within half a pixel along a bending line, and that the phase holds as segments leave the view, across a piece boundary, and across a record boundary of one polyline.
- MapLibre's `line-dasharray` (multiples of the width) and `BENTLEY_materials_line_style`'s 16-bit pattern both map to pixel patterns, each with a test.
- Casing: a wider stroke under a stroke, from one record.

### 3.3 CS-1330, image marks

- Points whose shape is an image rectangle in an atlas in the style's group, with coverage from the image's alpha, sized in pixels, from `FeatureSink` rows and from styles.
- A pin with an image replaces an HTML pin in one example that uses one. It needs no text shaping, so it lands before labels.

### 3.4 CS-1331, 3D Tiles vector content

- `3DTILES_content_gltf_vector` content arrives as glTF, through `io/gltfParse.ts` and the tiles module's content decode (CS-554), and becomes the same records, with feature IDs and properties from `EXT_mesh_features` and `EXT_structural_metadata`.
- Legacy 3D Tiles 1.0 `vctr` and `geom` tiles are CS-1337's (proposed), not CS-1331's.
- A fixture tileset from the extension's published samples draws, and picks return stable IDs. Its license is checked before it joins the catalog.

### 3.5 CS-1332, the vector path as a render feature

- The vector path registers its passes in CS-848's slots: `opaque`, `translucent`, `overlay` (after tone mapping, as the owner answered), and `ground` once CS-1334 lands.
- It declares per kind that it writes IDs, gives a ray adapter (strokes and fills) and casts shadows (opaque 3D fills only), and the test that refuses a feature with no declarations passes.
- Its context reaches the GPU only through the seams (CS-972), and the seams' bypass tests cover it.
- Records take CS-1118's draw layers once that item lands.

### 3.6 CS-1333, the glyph spike

- One page, on the executor's own server, draws the same labels both ways: the coverage kernel over outlines, and a multi-channel distance-field atlas. Its glyph outlines come from a font already licensed for the repository's tests, or from the font CS-1326 adds under Q7; it ships nothing.
- It states: quality at 10, 12, 16 and 64 pixels, halos of 1 and 2 pixels, GPU time at 2,000 and 20,000 glyphs, and memory per font. Measured through Dyno on the Mac's Apple M-series GPU and on the NVIDIA RTX laptop GPU, with run IDs.
- It ends with the decision asked and a recommendation. "Can't tell" is an honest answer for a GPU it couldn't run on.
- It takes the gpu lock for every browser run.

### 3.7 CS-1334, vector draping through CS-654's mechanism

CS-654 chose the mechanism: a compute pass resolves draped marks per pixel from the depth prepass and screen bins into a projection buffer, which receivers load before lighting ([surface-projection.md](../../design/surface-projection.md), section 4). [Its plan](2026-11-24-surface-projection.md), section 3.1, adds what CS-1334 builds for it to the points below.

- Strokes and fills with `clamp: "terrain"` draw on the terrain through the mechanism CS-654 chose, from the coverage functions the design's section 6 hands it. `clamp: "all"` (terrain, tilesets and models) follows on the same mechanism in the surface plan's P9, so alpha.1's path carries terrain only.
- CS-261's "not drawn yet" branch and its report go.
- A pick on a draped mark returns the feature's stable ID.
- A Dyno measurement of an in-memory layer the size of a city's streets and blocks, draped on terrain, with run IDs cited.

### 3.8 CS-1335, GeoJSON draped on terrain

- GeoJSON with no heights, or with a clamp option, loads with `clamp: "terrain"` and draws on the terrain through CS-1334. Tested on a fixture over recorded terrain, with no outside service.

### 3.9 CS-1324, the runtime's workspace

- The workspace exists at `cesium-runtime/` in this repository's root (Q6), with the crates CS-1129 names (the IR, the styling runtime; the 3D Tiles decoder's crate may start empty) and a WebAssembly package for browsers. Its build uses the approved Rust toolchain (as CS-57's naga crate does). It moves out later to its own repository, `cesium-runtime`.
- It stays self-contained: nothing in `packages/` imports its source, and 2.0 uses only its built WebAssembly package. A test fails on an import into `cesium-runtime/` from `packages/`.
- This is a build pipeline change: CI gains a Rust toolchain and a WebAssembly build step, and the packed-set and bundle checks learn the package. The commit says so, and the changes to CI are the item's, run under the repository's release rules.
- 2.0 pins the package's version, loads it into the worker pool's workers as job types (styling-runtime.md, section 6), and runs one trivial job end to end on transferred buffers, with no shared memory required. A test in 2.0 runs that job.
- The package's size and start time are measured through Dyno and recorded, since CS-1133 sets no budget (styling-runtime.md, section 12, item 9).

### 3.10 CS-1325, the IR for GPU kernels

- On CS-1208's move of `FORMAT.md` and the conformance vectors into the IR crate: loops bounded by a constant, the item rate, and whatever string handling collision needs, each with conformance vectors, a CPU evaluator, and 2.0's emitter.
- A plan-format stage for a GPU kernel, shaped as styling-runtime.md's `GpuKernel` (reads, writes, `maxItems`, `dropped`), versioned with additive minors and refusal by name (section 8 there).
- 2.0's IR emitter writes a compute kernel from it, applying the GPU-safety rules itself (constant loop bounds, clamped indices) rather than trusting the runtime.

### 3.11 CS-1326, shaping and candidates

- Text shaping and candidate positions as runtime jobs on the CPU (CS-1137), with a font under the SIL Open Font License and a Rust shaping crate under a permissive license such as MIT or Apache-2.0 (Q7), writing `glyphRun` rows: per label its anchor, feature key, candidates and, along a line, its window of up to 16 simplified vertices; per glyph its glyph, offset and advance.
- Before either is added, each is checked for license, maintenance and security, and CS-1326's report names both for the owner's review.
- The font's glyph outlines go into the glyph table the drawing side reads (the design's section 3.2).
- Tested on fixtures in the runtime's crate and through the WebAssembly package in 2.0.

### 3.12 CS-1327, the collision kernel

- Label collision and fading as an IR compute kernel the runtime plans with declared buffers, reading the candidates, the camera and the depth pyramid (viewer inputs, CS-1206), and writing per label: shown, opacity and the chosen candidate. 2.0 compiles it for WebGPU and runs it each tick.
- Overflow is counted and reported on `Engine.errors` (CS-1138).
- A label that straddles a tile edge is placed once, keyed by its feature's key. Tested on a fixture. This test moved here from CS-557 (the owner's release change, 2026-11-24); it belongs to CS-259 (alpha.3), and MVT draws without labels in alpha.1.

### 3.13 CS-1328, collision on WebGL 2

- The CPU form of CS-1327 as runtime jobs (CS-1135), one tick behind, agreeing with CS-1327 to a stated bound on a shared fixture.

### 3.14 CS-259, labels

- Glyphs drawn by CS-1333's method, from CS-1326's glyph runs, reading CS-1327's result in the same tick.
- Point labels, and labels along a line placed each tick by distance along their window, keeping their spacing in pixels at every zoom. Tests on a CPU twin: the spacing at two zoom levels, and a 100-pixel label on a recorded road with a vertex every pixel or two stays shown.
- A pick on a label returns its feature.
- Replaces HTML overlays for labels in the examples that use them. Pins come with CS-1330.

### 3.15 CS-260, CAD display extensions

- `BENTLEY_materials_line_style` and `BENTLEY_materials_point_style` become stroke and point styles. A style expression's stroke overrides a material's line style.
- The same-feature depth mode, a fourth beside CS-1118's three (the owner, 2026-11-24: "Yes, edges too"): a fragment passes the plain depth test, or is within a tolerance of the stored depth on the same feature. Tests: a 3-pixel edge keeps its outer half at a silhouette, and an edge shared by two features shows on both sides.
- `EXT_mesh_primitive_edge_visibility`: stroke records over the mesh's vertices, silhouettes tested per view in the cull, in the same-feature mode.
- `BENTLEY_materials_planar_fill`: `behind` through the ID target in the opaque slot, and by the declared order in the translucent sort; `backgroundFill` from the view's background.
- glTF line primitives draw as strokes, and the one-pixel `opaqueLines` pipeline goes.
- Asset 4665927 joins the catalog once its license is checked, and the parity suite that shows it compares against 1.x.
- No general depth shift: asset 2464651's coincident faces still fight, and a test says so.

### 3.16 CS-309, B-rep trims

- Trims and planar faces use `coverage.slang` as the fills do, with one contract, its cap and its fallback.
- Its edges moved to CS-1336, in CS-309's item file.

### 3.17 CS-1336, B-rep edges and sections

- B-rep edges and sections become stroke records of quadratic pieces, refined per view in the cull, in CS-260's same-feature depth mode.
- Snaps and measurements still answer from the exact source.

### 3.18 CS-1337, legacy vector and geometry tiles

- The release plan puts "glTF and 3D Tiles at 1.x's coverage" in beta.1, and 1.x draws 3D Tiles 1.0 `vctr` and `geom` tiles; parity.md lists them as unsupported with no milestone. They decode into the same records, and `io/composite.ts` stops skipping them.
- Whether they belong at beta.1 or are left to 1.x's upgrade path is the owner's call; until then this item is a proposal.

## 4. The items this plan filed

Filed on main on 2026-11-24 as proposals, after a duplicate check against `work/items`: CS-1129, CS-1131, CS-1133, CS-1135, CS-1136 and CS-1137 are answered decisions with no build item; CS-1206 (the viewer-input interface) and CS-1208 (`FORMAT.md` and the vectors to the IR crate) are linked below, not duplicated (CS-1208 and CS-1324 are now planned, on alpha.1's path; CS-1205 and CS-1206 are planned, for CS-102); CS-655 builds classification by volumes, not vector draping; no item started the workspace, shaped text, or built collision.

- **The vector path,** project CS-190:
  - CS-1329, "Dashes and casing on the stroke path, in ground and pixel units". Needs CS-261.
  - CS-1330, "Image marks: pins, sprites and picture markers on the point path". Needs CS-261.
  - CS-1331, "3D Tiles vector content through the vector path". Needs CS-261 and CS-554.
  - CS-1332, "The vector path as a render feature in CS-848's slots". Needs CS-261, CS-848 and CS-972.
  - CS-1333, "Spike: glyphs by the coverage kernel or a distance-field atlas". Needs CS-258.
  - CS-1334, "Vector strokes and fills draped on terrain, through CS-654's chosen mechanism". Needs CS-654 and CS-261.
  - CS-1336, "B-rep edges and sections on the stroke path", split from CS-309. Needs CS-260 and CS-309.
  - CS-1337, "Legacy 3D Tiles 1.0 vector and geometry tiles (`vctr`, `geom`) through the vector path". Needs CS-261 and CS-554. A proposal for the owner to decide with the others: are they in beta.1's 1.x coverage?
- **GeoJSON on terrain,** project CS-191: CS-1335, "GeoJSON draped on terrain". Needs CS-661 and CS-1334.
- **The styling runtime's first pieces,** project CS-190, because the owner's Q2 answer puts them there ("as part of this project", asked in CS-190's design). The runtime's decisions (CS-1129 to CS-1137) and CS-1206 and CS-1208 are under CS-10; CS-1325, the IR crate's part, stays under CS-190 and may move to CS-10:
  - CS-1324, "The styling runtime's Rust workspace and its WebAssembly package, loaded as job types". Needs nothing but the owner's answer to Q6, recorded here.
  - CS-1325, "The IR crate grows bounded loops, the item rate and a GPU-kernel stage". Needs CS-1324 and CS-1208.
  - CS-1326, "Text shaping and label candidates as runtime jobs". Needs CS-1324.
  - CS-1327, "Label collision and fading as the runtime's GPU kernel". Needs CS-1325, CS-1326 and CS-1206.
  - CS-1328, "The WebGL 2 CPU form of label collision, as runtime jobs". Needs CS-1327.
- **The needs on main now:**
  - CS-1208 needs CS-1324 (the IR crate must exist to move into).
  - CS-259 needs CS-258, CS-261, CS-1326, CS-1327 and CS-1333; its pins moved to CS-1330.
  - CS-260 needs CS-258, CS-1329 and CS-1118.
  - CS-309 needs CS-258 and CS-261, trims only; its edges are CS-1336.
  - CS-557 adds CS-1334 and does not need CS-259: MVT draws without labels in alpha.1, and its tile-edge label test moved to CS-259 (alpha.3).
  - CS-558 needs CS-552, CS-555, CS-261 and CS-1334 instead of CS-557 (the chief of staff's call): its done-when draws nothing MVT brings, labels included.
  - CS-661 stays on CS-261, flat; GeoJSON on terrain is CS-1335. Recommended for CS-661: GeoJSON without heights loads as `clamp: "terrain"`, so it is reported and not drawn until CS-1335, rather than drawn at height zero under the terrain and changed later.
  - CS-261 has the owner's Q5 scope note, pointing to CS-1331.
- **CS-848** takes the `overlay` slot after tone mapping into its slot contract before alpha.1 (the orchestrator tells CS-848).

## 5. What this plan leaves to others

- **The surface projection (CS-654)** chooses draping's mechanism and owns decals; CS-1334 builds it for vectors.
- **Imagery on tilesets and models (CS-656)** is CS-654's to connect with vector draping.
- **The styling runtime beyond its first pieces** (generators, the plan format's other stages, the C interface, the 3D Tiles decoder) stays with styling-runtime.md's open list.
- **The geometry generators (CS-644, CS-645)** draw extrusions and walls as meshes, sharing edge types (CS-643) and triangulation with V3.
- **The language** (CS-1140, CS-1232, CS-267) stays out of this plan; V4 adds only `lines` and `polygons` fields to today's `VectorStyle`.
