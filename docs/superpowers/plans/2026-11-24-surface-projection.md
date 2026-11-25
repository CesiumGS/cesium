# Surface projection: plan

**Status (2026-11-25):** written for CS-654, revised after its outside review, and placed by the owner's answers to Q2 and Q3. Nothing is built. It gates CS-1334 on a run on an NVIDIA GPU, gives CS-1334 the mechanism to build, says what CS-655 and CS-656 build on it, and lists new work for the main session to file. No item numbers are chosen here for new work: P0 and P4 to P9 are this plan's letters until the main session files them.

**Goal:** vector marks, imagery, images and volumes projected onto terrain, tilesets and models through one vocabulary (region, targets, effect) and one target mask, with draped strokes and fills on terrain first, because MVT (CS-557), Esri feature services (CS-558) and GeoJSON on terrain (CS-1335) wait on them for alpha.1.

**Design:** [surface-projection.md](../../design/surface-projection.md). Read its "Decisions at a glance", "The mechanism" and "What was measured" before this.

**Sources:** the owner's release planning of 2026-11-17 and CS-1112 A; [vector-drawing.md](../../design/vector-drawing.md), section 6, and [its plan](2026-11-24-vector-drawing.md), section 3.7 (CS-1334); CS-848, CS-1118, CS-1119, CS-276, CS-277; the spike `spikes/surfaceProjection.ts` and its Dyno runs.

## 1. Decisions

**Chosen by measurement on the Apple M2 (the design's section 6):** marks, shapes and images are resolved per pixel into a projection buffer by one compute pass over the depth prepass, from screen bins built per view each tick, and each receiver applies its pixel's buffer before lighting. A loop over the bins in every receiver's own shader was measured there and rejected. NVIDIA can't tell yet: P0 measures it before CS-1334 starts (section 2). Imagery on tilesets and models uses texture space, a slice per receiver tile, as terrain's imagery does.

**Calls, reversible** (the design's sections 3.3, 4.3, 4.4, 5.1 and 10): inverted classification is a set's `keep: "outside"`; projections are lit as the receiver is, with an `unlit` option; the record's plane is gnomonic; receivers under a curvilinear reprojection take none yet; CS-1334 drapes on terrain only, and `clamp: "all"` follows in P9; WebGL 2 drapes marks in texture space.

**The owner's questions** (the design's section 9):

- Q1, what a render feature may put in CS-848's `ground` slot: decided (the owner, 2026-11-25, through CS-1400): "Through IR too". Public render features take only IR functions and the built-in kinds, and engine-internal features keep native Slang, so the slot takes entries of the built-in kinds only (A).
- Q2, translucent receivers: decided (the owner, 2026-11-25): "Before beta.1". P7 lands before beta.1, its cost measured in Dyno first.
- Q3, point clouds and splats: decided (the owner, 2026-11-25): "Before beta.1". Point clouds reach 1.x's parity; splats come with them where the same receiver path fits, the rest a stated difference. P6 lands before beta.1.

**Before beta.1, by the owner's rule** ("feature complete through the alphas"): P6, P7 and P9 are parity with 1.x, so each is placed before beta.1. P9 is parity because 1.x drapes onto 3D Tiles (`ClassificationType.CESIUM_3D_TILE` and `BOTH`).

## 2. Order

- **A gate first: P0.** `dyno lab surfaceProjection` runs on an NVIDIA GPU (the RTX laptop the handbook's measurements use), at revision 4 of the spike or later (the first that stops on a GPU error). It **reopens the mechanism's choice** if receiver-side, drawn depth first, costs at most twice the projection buffer with its load in **all four** oblique and street cases (both densities) at 4×, the engine's setting. One or some cases within twice are reported but don't reopen it alone, and the 1× rows don't count, since their load is noise (the design's section 6). At that cost, receiver-side's gains (translucent receivers, points, features and curvilinear placement at hand, the scene's four samples at edges) would outweigh the difference (the design's section 12). If it reopens, P0's report says so and the main session files a decision for the owner before CS-1334 starts; otherwise CS-1334 starts as planned. "Can't tell" (a run that won't settle on that machine) is reported as such, and is a reason to measure again, not to proceed silently.
- **Then:** CS-1334, on CS-261, P0 and this design. It builds the mechanism with draped strokes and fills on terrain as its first source. It is on alpha.1's path, since CS-557 needs it.
- **On CS-1334:** CS-655 (classification, with CS-1119's shared primitive), P4 (decals and projected images), P5 (WebGL 2's forms), P9 (`clamp: "all"`, before beta.1), P8 (draped dashes and casing, with CS-1329), P7 (translucent receivers, before beta.1) and, on CS-655 too, P6 (point clouds and splats, before beta.1, with CS-276 and CS-277).
- **On P4:** CS-667 (panoramas) and CS-673 (sensors).
- **On this design alone:** CS-656 (imagery on tilesets and models), which uses texture space, not the bins.
- **Then, as the vector plan has it:** CS-1335 (GeoJSON on terrain) on CS-1334 and CS-661; CS-557 and CS-558 on CS-1334.

## 3. Milestones

Per the cost rules: Sonnet by default, Opus for CS-1334 (a new pass and a load in every receiver's shader) and P4 (depth maps at a point). Each runs typecheck, eslint and prettier on its files, `npm run shaders:check` for any Slang change, reads the Metal output of a changed kernel (`node scripts/dumpMsl.mjs`) before its first browser run, and `npm run surface` when it changes an entry point. Pixel results are tested on CPU twins of the kernels and on Dyno lab cases, never on the fake device. Changes to the surface shader run the parity suites that draw receivers (`globe`, `imagery`, `tileset`, `models`, `translucency`, `customShader`) through Dyno, on the executor's own server, against the previous commit and a base commit, under the gpu lock. No durations: order and dependencies only.

| #       | Milestone                                                                                                   | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Done when | Needs                                       |
| ------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------- |
| P0      | **The spike on an NVIDIA GPU:** the gate before CS-1334.                                                    | none (a Dyno run; `spikes/surfaceProjection.ts` only if it needs a fix to run there)                                                                                                                                                                                                                                                                                                                                                                                                         | See 3.0   | CS-654                                      |
| CS-1334 | **The mechanism, with draped strokes and fills on terrain as its first source.**                            | `packages/core/src/vector/**`, `packages/core/src/shaders/surface.slang`, a new `packages/core/src/shaders/projections.slang`, `packages/core/src/render/view/` (`scenePasses.ts`, `viewFrame.ts`, `occlusionCull.ts`, `shadowBlocks.ts`), `packages/core/src/render/world/bundles.ts`, `packages/core/src/render/layout.ts`, `packages/core/src/scene/world/` (the target word), `packages/core/src/scene/world/rays.ts` (the ray adapter), `test/`, `lab/`, `handbook/src/tabs/vector.tsx` | See 3.1   | CS-654, CS-261, P0                          |
| CS-655  | **Classification:** shapes in the bins, closed meshes by parity, inverted sets, picks and highlights.       | `packages/core/src/shaders/projections.slang`, `packages/core/src/render/view/` (a parity pass beside `capPasses.ts`), `packages/core/src/scene/world/clips.ts` (CS-1119's shared shapes), `packages/core/src/io/gltfParse.ts`, `test/`, `lab/`                                                                                                                                                                                                                                              | See 3.2   | CS-1334, CS-1119                            |
| CS-656  | **Imagery on tilesets and models,** a slice per receiver tile.                                              | `packages/core/src/globe/GlobeImagery.ts`, `packages/core/src/globe/SlicePool.ts`, `packages/core/src/render/world/contentResources.ts`, `packages/core/src/shaders/surface.slang`, the tiles module, `test/`, `lab/`                                                                                                                                                                                                                                                                        | See 3.3   | CS-654                                      |
| P4      | **Decals and projected images:** planar, perspective and omnidirectional images, and depth maps at a point. | `packages/core/src/shaders/projections.slang`, `packages/core/src/render/view/` (a depth map pass beside the shadows'), `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                      | See 3.4   | CS-1334                                     |
| P5      | **WebGL 2's forms:** draped marks in texture space, shapes from a CPU list, meshes by the stencil.          | the WebGL 2 renderer's vector support, `test/`                                                                                                                                                                                                                                                                                                                                                                                                                                               | See 3.5   | CS-1334                                     |
| P6      | **Point clouds and splats as receivers,** before beta.1.                                                    | the point-cloud path CS-276 builds, the splat path CS-277 builds, `packages/core/src/shaders/projections.slang`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                             | See 3.6   | CS-1334, CS-655, CS-276 (CS-277 for splats) |
| P7      | **Translucent receivers take projections,** in their own shader, measured first, before beta.1.             | `packages/core/src/shaders/surface.slang`, `packages/core/src/shaders/projections.slang`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                    | See 3.7   | CS-1334                                     |
| P8      | **Draped dashes, casing and joins,** through CS-1329's stroke functions.                                    | `packages/core/src/shaders/projections.slang`, `packages/core/src/vector/**`, `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                                                                                | See 3.8   | CS-1334, CS-1329                            |
| P9      | **`clamp: "all"`:** draped marks on tilesets and models, before beta.1.                                     | `packages/core/src/vector/**`, `packages/core/src/shaders/projections.slang`, the tiles module (receiver tiles' height bounds), `test/`, `lab/`                                                                                                                                                                                                                                                                                                                                              | See 3.9   | CS-1334                                     |

### 3.0 P0, the gate

- `dyno lab surfaceProjection` on the NVIDIA RTX laptop GPU, both densities, 4× and 1×, with the run ID cited.
- Its report gives, per view, receiver-side drawn depth first against the projection buffer with and without its load, and says whether section 2's rule reopens the choice.

### 3.1 CS-1334, the mechanism with draped strokes and fills on terrain

The vector plan's section 3.7 stays CS-1334's done-when; this adds what the chosen mechanism needs.

- **The binding budget first.** A test counts the resolve's storage buffers per stage, and the surface shader's bindings with the buffer's three or four textures added (the design's section 11), against the `base` profile, before anything is added.
- **The bins.** A compute kernel in the per-view cull pass puts each visible entry into the 32 × 32 pixel bins its footprint's box reaches (from the lowest to the highest terrain under it, clipped at the near plane), and a second sorts each bin by order. A bin's capacity is a constant (256 to start). A full bin keeps the first entries in order and drops the rest; drops are counted and reported once per view on `Engine.errors`, and a test overflows a bin and checks which entries stayed.
- **Tighter binning, measured.** Binning after the prepass, against each bin's range of rebuilt ground points (the design's section 4.1), is built behind a development knob and measured in Dyno against binning by footprint boxes, on the city layer at a grazing view; the report says which stays.
- **The prepass** runs in a view with projections whatever ambient occlusion says, behind a flag of its own that replaces `frame.ambient` where it decides the prepass and occlusion culling's first-phase depth (`scenePasses.ts`, `occlusionCull.ts`), and isn't capped by `AO_MAX_PIXELS` (`shadowBlocks.ts`). It writes each pixel's draw index and feature ID into one more single-sampled `rg32uint` target (the prepass bundle's color formats in `render/world/bundles.ts` grow by one). Its cost with ambient occlusion off is measured. A test culls by occlusion with ambient occlusion off and checks that second-phase draws take projections.
- **Curvilinear placement.** Receivers placed across a curvilinear reprojection take no projections yet, and say so on `Engine.errors` (the design's section 4.4); a test checks both.
- **The resolve.** One compute pass over the view after the prepass: each pixel rebuilds its ground point from the prepass's depth, reads its bin (bounded by the capacity), tests each entry's targets against its draw's target word, evaluates it, blends a record once (its largest coverage), and writes the projection buffer (premultiplied color and coverage) and its pick feature. A second buffer for `unlit` projections only in a view that has some.
- **The receivers' load.** In `surface.slang`'s fragment stage, in the opaque pass, after the material and the custom shader and before lighting: one load of the pixel's buffer, applied only where the pixel's prepass draw is the receiver's own draw. Translucent receivers take none yet (the design's section 7), and a test says so.
- **Unlit receivers.** Terrain drawn unlit (display-referred imagery) takes lit and `unlit` projections as the design's section 4.3 says, tested beside lit terrain.
- **The target word** per draw record: three class bits and up to 29 group bits, set by the world. Named groups past 29 are reported on `Engine.errors` and not drawn wrong, and a test names 30.
- **Feature filters.** The resolve reads a filter bit per feature from CS-815's state columns for the pixel's feature (the design's section 3.2); a test filters a feature out and back in without a recompile.
- **The record's plane** for draped records: the gnomonic plane at the record's origin (the design's section 4.4). A CPU test maps receiver points within 50 km and 3,000 m of a record's origin and compares them with float64 geodetic positions; the test states the bound it finds.
- **Pixel widths** from the resolve's own differences across a pixel (neighbors' depths), tested on a CPU twin at a grazing angle.
- **Picks** per the design's section 8, in a Dyno lab case.
- **Rays.** A ray adapter for draped marks: CPU twins of the stroke and fill coverage functions, tested against the resolve's coverage on fixtures, and a `World.castRays` query that names the draped feature at the hit (the design's section 8).
- CS-261's "not drawn yet" branch goes for `clamp: "terrain"`; batches that say `"all"` keep it until P9.
- **Measured through Dyno,** with run IDs: the receivers' load against a plain pass drawn the same way, depth first (the spike couldn't settle it: the design's section 6); the vector plan's city-sized layer draped on terrain; and the resolve's cost in the engine against the spike's.
- The parity suites that draw receivers give the same results as the previous commit with no projections in view.
- The handbook's vector tab says what's built.

### 3.2 CS-655, classification

- Boxes and extruded polygons as bin entries, tested at the receiver with the clip table's inside tests, through CS-1119's one primitive.
- Closed meshes (glTF classification content, `CESIUM_3D_TILE_CLASSIFICATION`) by a parity pass after the depth prepass, one channel per mesh group: eight groups in two `rgba8unorm` targets, up to 32 in eight, or 32 in one `r32uint` word by `atomicXor` if that measures better; the resolve reads them. More groups than the targets hold are reported, not drawn wrong. A test classifies with a mesh that isn't closed and says what it does.
- `keep: "outside"` (inverted), tested beside `keep: "inside"` on the same scene. In an inverted set, a dropped bin entry is a correctness error (the design's section 3.3): it is reported as one, not as a quiet drop, and a test overflows a bin under an inverted set and checks the report.
- A pick on a classified pixel returns the volume's feature; a highlight is its state column's tint.
- A Dyno lab case against 1.x's classification on a shared scene, as the parity suites compare.

### 3.3 CS-656, imagery on tilesets and models

- `GlobeImagery`'s compositor gives a slice to each receiver tile (tileset tiles, models) over its geographic rectangle, at the imagery level matching the tile's geometric error, from the same slice pool and budget as terrain's.
- The receiver maps its position to its slice by a per-tile affine map from its east-north-up plane; a CPU test bounds the map's error over the largest tile it serves.
- Each imagery layer's targets say which receivers it drapes onto.
- A Dyno lab case: a photogrammetry tileset with imagery draped, sharp up close, against 1.x's imagery on 3D Tiles where it has it.

### 3.4 P4, decals and projected images

- Images in a texture array in the projections' group, a constant count; planar (a box) and perspective (a frustum) projections as bin entries.
- A depth map rendered at a point with receivers as casters (a shadow map's pass), so a projection paints only what its point sees.
- The omnidirectional forms: an image as a cube map or an equirectangular image, and a cube of six depth maps at the point, for 360° panoramas and sensor cones wider than 180° (the design's section 5.4).
- CS-667 and CS-673 then need P4 for their projection onto the scene.

### 3.5 P5, WebGL 2

- Draped marks drawn into a slice per terrain tile by render-to-texture; the stated difference in pixel widths (the design's section 10) in the renderer's documentation.
- Shapes from a per-view CPU list in a data texture; closed meshes by the stencil.

### 3.6 P6, point clouds and splats as receivers

The design's section 2.1, before beta.1 (the owner's Q3 answer). It needs CS-655, whose shapes in the bins and parity pass its tests use.

- **Point clouds:** after CS-276's depth pass, a pass over the view writes each pixel's nearest point into the prepass's depth and its draw index and feature target where it is nearer, before the parity pass and the resolve; in CS-276's color pass, a point that wins its pixel loads the projection buffer, compares the draw, and mixes it in before eye-dome lighting.
- **Gaussian splats:** each splat evaluates its bins once at its center in its per-splat compute step (marks, shapes, images) and tints its color. Splats aren't classified by closed meshes, which need the prepass they aren't in: the design's finding under the owner's rule ("where the same receiver path fits, the rest a stated difference"), and the item's report says so.
- **Tests:** CPU twins (which points a box and a closed mesh classify; which splat centers a box classifies); a Dyno lab case on a synthetic point set classified by a box and a closed mesh, and a splat set classified by a box, counting classified points and splats against the twins; and, once CS-276 draws `pnts`, a parity suite on 1.x's point-cloud classification scene (its gallery's `3d-tiles-point-cloud-classification`), compared with 1.x.

### 3.7 P7, translucent receivers

- The resolve's evaluation runs in the translucent pass's surface shader for translucent receivers, reading the same bins. The spike found that loop in a receiver's shader dearer than the resolve by a wide margin (the design's section 6), so P7 measures it in Dyno on a translucent tileset over a draped city first, and states its cost per translucent fragment, before it's on by default. It lands before beta.1 (the owner's Q2 answer). Translucent receivers aren't in the prepass, so closed meshes' parity can't reach them: P7's measured-first design says how they take closed-mesh classification (for example the design's coarse inside grid, section 2.1), or states that they don't.

### 3.8 P8, draped dashes, casing and joins

- Draped strokes with miter, bevel, butt and square ends, ground and pixel dashes, and casing, through CS-1329's stroke functions in the resolve (the design's section 5.1): entries carry their neighbor vertices, ground dashes read the stored distance and the piece's phase, pixel dashes the on-screen distance the vector path's cull sums per view, and a casing is the record again, wider, earlier in order.
- Tested on CPU twins shared with CS-1329, and in a Dyno lab case of a dashed, cased road draped on hills.

### 3.9 P9, `clamp: "all"`

Before beta.1: 1.x drapes onto 3D Tiles (`CESIUM_3D_TILE` and `BOTH`), so this is parity, and the owner's rule puts parity in the alphas.

- Footprint boxes from every receiver tile's height bounds (tilesets and models as well as terrain), so a tower under a road finds the road.
- Draping onto unlit (display-referred) tiles, such as photogrammetry, tested beside lit ones (the design's section 4.3).
- CS-261's "not drawn yet" report for `"all"` batches goes.

## 4. New work for the main session

Not filed: the main session files these, after a duplicate check.

- **P0,** project CS-190: "The surface-projection spike on an NVIDIA GPU: the gate before CS-1334". Needs CS-654. CS-1334 needs it.
- **P4,** project CS-190: "Decals and projected images: planar, perspective and omnidirectional images, and depth maps at a point". Needs CS-1334.
- **P5,** project CS-190: "Surface projection on WebGL 2: draped marks in texture space, shapes from a CPU list, meshes by the stencil". Needs CS-1334.
- **P6,** project CS-190, before beta.1: "Point clouds and Gaussian splats take surface projections". Needs CS-1334, CS-655 and CS-276 (and CS-277 for splats).
- **P7,** project CS-190, before beta.1: "Translucent receivers take surface projections, measured first". Needs CS-1334.
- **P8,** project CS-190: "Draped dashes, casing and joins through CS-1329's stroke functions". Needs CS-1334 and CS-1329.
- **P9,** project CS-190, before beta.1 (parity): "`clamp: "all"`: draped marks on tilesets and models". Needs CS-1334.
- **Needs to change on main:**
  - CS-1334 needs P0, and its done-when grows by section 3.1 (it was filed by the vector plan; this plan was asked to file it or refine it). It drapes on terrain only; `"all"` is P9.
  - CS-655 needs CS-1334 and CS-1119, beside CS-654.
  - CS-667 and CS-673 need P4, beside CS-654.
  - CS-656 stays on CS-654 alone.
  - CS-848's documentation of the `ground` slot says it takes entries of the built-in kinds only (Q1, A).
- **No open decision items:** Q1, Q2 and Q3 are answered.
- **Answered (the owner, 2026-11-25):** Q1 ("Through IR too"), and Q2 and Q3 ("Before beta.1"); recorded in the design's section 9.
