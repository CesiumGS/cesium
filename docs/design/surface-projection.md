# Surface projection: classification, draping and decals (design, 2026-11-24)

**What this holds:** The design CS-654 asks for: one way to project vector marks, imagery, images and volumes onto terrain, tilesets and models, with one target mask that generalizes 1.x's `ClassificationType`, an inverted mode, and a place in the translucency compositor. It chooses the mechanism from measurements (section 6). The plan that turns it into work is [2026-11-24-surface-projection.md](../superpowers/plans/2026-11-24-surface-projection.md).

**Read first:** "Decisions at a glance" (section 1), "The mechanism" (section 4) and "What was measured" (section 6).

**What it read.** The branch of CS-258's vector drawing design (`hitld/CS-258-vector-drawing-design` at `4d534210b4`, main plus that design), 2026-11-24. A claim about existing code or documents is marked _checked_ (read on that commit, in the file named) or _unverified_. 1.x's behavior is from [clamping-1x-spec.md](clamping-1x-spec.md), section 4, read here as data. Everything about the new path is design, not code. Type sketches fix ideas; they aren't an API.

**Its inputs:**

- The owner's release planning of 2026-11-17 ([the decision](../decisions/2026-11-17-release-plan-and-parity.md)): one surface-projection design for classification, draping and decals, "its mechanism is the design's to choose".
- [vector-drawing.md](vector-drawing.md), section 6: draped strokes and fills wait for this mechanism (the owner's Q1, 2026-11-24, "B: wait for CS-654"); the vector path hands over `clamp` by intent and coverage functions evaluable at any point.
- CS-1112 (owner, 2026-11-23, A): this design uses the clip vocabulary of CS-1119, a region, its targets and its effect.
- CS-848: the render-feature slots, where `ground` is reserved for drawing onto receivers ([content-source-seam.md](content-source-seam.md), "Slots, not free order").
- CS-1118 and CS-1110 (owner, A): draw layers (layer, depth mode, order) replace `DrawOptions.underlay`.
- The items that wait on this one: CS-655 (classification), CS-656 (imagery on tilesets and models), CS-667 (panoramas projected onto the scene), CS-673 (sensor footprints), and, through the vector plan, CS-1334 (draped strokes and fills), then CS-557, CS-558 and CS-1335.

## 1. Decisions at a glance

| Part                                                                                                                                                              | Status                                                                         | Where           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------- |
| A projection is a region, its targets and its effect, in CS-1119's words                                                                                          | Decided (owner, 2026-11-23: CS-1112 A)                                         | Section 3       |
| The target mask: receiver classes and named scene items, by bits per draw                                                                                         | Designed here                                                                  | Section 3.2     |
| Inverted classification is `keep: "outside"`, as a clip set keeps                                                                                                 | Designed here (a call, reversible)                                             | Section 3.3     |
| Marks, shapes and images: **a projection buffer**, resolved per pixel by compute from the depth prepass and screen bins, applied by each receiver before lighting | Chosen here, from measurements                                                 | Sections 4, 6   |
| Receivers don't loop over projections in their own shader                                                                                                         | Rejected on the Apple M2; NVIDIA can't tell yet, and a run there gates CS-1334 | Sections 6, 12  |
| Imagery on tilesets and models: **texture space**, a slice per receiver tile, as terrain's imagery                                                                | Chosen here                                                                    | Section 5.2     |
| Closed meshes (classification meshes): parity counted against the prepass's depth, as section caps count                                                          | Designed here                                                                  | Section 5.3     |
| Projections are lit as the receiver is; an unlit option mixes after lighting                                                                                      | Designed here (a call, reversible)                                             | Section 4.3     |
| Projections reach the translucency compositor in their receiver's color; translucent receivers take them before beta.1 (P7)                                       | Decided (owner, 2026-11-25): Q2                                                | Sections 7, 9   |
| Picks return the projection's feature where it covers half the pixel                                                                                              | Designed here, as the vector design's rule                                     | Section 8       |
| What the `ground` slot takes in CS-848's public contract: entries of the built-in kinds only                                                                      | Decided (owner, 2026-11-25): Q1, through CS-1400, "Through IR too"             | Section 9       |
| WebGL 2: texture space for draped marks, a stated difference                                                                                                      | Designed here (a call, reversible)                                             | Section 10      |
| Point clouds and Gaussian splats take projections before beta.1 (P6)                                                                                              | Decided (owner, 2026-11-25): Q3, "Before beta.1"                               | Sections 2.1, 9 |
| Splats take what the bins hold, not closed-mesh classification (owner: splats "where the same receiver path fits, the rest a stated difference")                  | Designed here, under that rule (a finding, reversible)                         | Section 2.1     |

## 2. What projects, onto what

**Sources** (what is projected):

| Source                                                      | Its region                                    | Its effect                                            | Item                 |
| ----------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------- | -------------------- |
| Draped strokes and fills (`clamp: "terrain"` or `"all"`)    | each mark's footprint, at every height        | paint: the mark's color at its coverage               | CS-1334, then CS-557 |
| Imagery layers on tilesets and models                       | the layer's extent, at every height           | image: the layer's texels, by a geographic projection | CS-656               |
| Classification volumes: boxes, extruded polygons            | the shape                                     | tint, highlight, pick                                 | CS-655               |
| Classification meshes (glTF classification, 1.x's tilesets) | the closed mesh                               | tint, highlight, pick                                 | CS-655               |
| Decals: an image projected along a direction                | a box                                         | image: planar projection                              | plan item P4         |
| Projected images from a point (panoramas)                   | a frustum, and what the point sees            | image: perspective projection, occluded               | CS-667, on P4        |
| Sensor footprints                                           | a cone or a pyramid, and what the sensor sees | tint                                                  | CS-673, on P4        |

**Receivers** (what projections land on): everything the surface shader draws (`surface.slang`: _checked_): terrain, 3D Tiles meshes, glTF models and B-rep faces, opaque ones in the first version (translucent ones: section 7). Each receiver draw belongs to one class (terrain, tileset, model) and to any named scene items it is part of (section 3.2).

**Not receivers:** vector marks themselves, lines and the sky. **Point clouds and Gaussian splats** are receivers before beta.1 (the owner, 2026-11-25, Q3: "Before beta.1"); their side is designed in section 2.1. 1.x does classify point clouds (_checked_, 1.x's gallery, `apps/sandcastle/gallery/3d-tiles-point-cloud-classification/main.js`: a point-cloud tileset classified by a classification tileset with `classificationType: ClassificationType.CESIUM_3D_TILE`, styled per feature and picked). 2.0 draws neither yet: glTF point primitives are skipped (_checked_, `io/gltfParse.ts`: "points not drawn yet") until CS-276, and Gaussian splats come with CS-277.

### 2.1 Point clouds and splats as receivers

The owner placed both before beta.1 (Q3, section 9): point clouds at 1.x's parity, and splats with them where the same receiver path fits, the rest a stated difference. Here is each one's side:

- **Point clouds** (CS-276: two compute passes, the nearest point's depth per pixel by atomics, then its color where the depth matches, then eye-dome lighting). After the depth pass, a pass over the view writes each pixel's nearest point into the prepass's depth and its draw index and feature target where it is nearer than what the prepass drew, as today's point-symbol pass (the vector point path's tiny symbols, rasterized in the cull) writes their depth into the opaque pass (_checked_, `shaders/splat.slang`). That write comes after the prepass and **before the parity pass** (section 5.3) and the resolve, so closed meshes count their faces behind points too, and the resolve then sees point pixels as any receiver's, targets and features included (a point cloud is a tileset or a model by class). In the color pass, a point that wins its pixel loads the pixel's projection buffer, compares the draw, and mixes it into its color before eye-dome lighting. Cost: one extra pass over the view, and one load per winning point; no new resolve.
- **Gaussian splats** (CS-277: sorted and blended). They are blended, so like translucent receivers they aren't in the prepass. Each splat evaluates its bins once, at its center, in its per-splat compute step, with the resolve's functions for what the bins hold (marks, shapes such as boxes and extruded polygons, and images), and tints its color. A projection's edge is then a splat's size, not a pixel's: a stated difference from a pixel's edge, fine for classification and coarse for thin strokes.
- **Splats and closed meshes:** closed meshes aren't in the bins; they classify by a parity count against the prepass's depth (section 5.3), and splats aren't in the prepass. So **splats aren't classified by closed meshes**: a stated difference, from 1.x wherever 1.x classifies its splats by meshes (_unverified_). A later option, not a commitment: bake each closed mesh group into a coarse inside grid at load (a 3D texture of which cells lie inside, by the same parity along one axis), and test a splat's center against it; its edges would be the grid's cells.
- **Translucent receivers meet the same limit** (P7): what isn't in the prepass can't get parity, so P7's measured-first design must say how translucent receivers take closed-mesh classification, or state that they don't.
- **Tests:** CPU twins (which points a box and a closed mesh classify; which splat centers a box classifies); a Dyno lab case on a synthetic point set classified by a box and a closed mesh, and a splat set classified by a box, counting classified points and splats against the twins; and, once CS-276 draws `pnts`, a parity suite on 1.x's gallery scene above (the point cloud and its classification tileset), compared with 1.x.

**Clamping isn't projection.** Points, labels and models clamp by moving their anchor to a height (`PointSource`, height captures: _checked_, `scenePasses.ts` `heightCapturesPass`). That is CS-1334's boundary with the vector design (vector-drawing.md, section 6), and it stays as it is.

**1.x, for parity** (clamping-1x-spec.md, section 4): `GroundPrimitive` and `ClassificationPrimitive` draw shadow volumes with a z-fail stencil; `GroundPolylinePrimitive` draws a volume per segment and tests the line's planes per pixel; `ClassificationType` is `TERRAIN`, `CESIUM_3D_TILE` or `BOTH`, decided by pass timing and one stencil bit; `Scene.invertClassification` shades what no volume covers; vector tiles and classification tilesets reuse those passes. Every one of them needs depth textures and a stencil buffer, and the volumes need watertight geometry.

## 3. The vocabulary

A **projection** is one region, its targets and its effect, the words CS-1119 uses for clips (CS-1112 A). A **projection set** is several of them combined, as a clip set combines its shapes.

```ts
interface Projection {
  region: ProjectionRegion; // where it acts
  targets?: ProjectionTargets; // what it lands on (default: everything drawn)
  effect: ProjectionEffect; // what it does there
  keep?: "inside" | "outside"; // "outside": inverted (section 3.3)
  layer?: DrawLayer; // CS-1118: its order among projections
}
```

### 3.1 Regions

- **A footprint:** a 2D shape on the ground (a mark's coverage function, an imagery layer's extent), at every height. Draped content is this.
- **A shape:** a box, or a polygon extruded between two heights: `ClipShape`'s kinds (_checked_, `scene/world/clips.ts`), in a reference frame. Classification by analytic volumes is this.
- **A closed mesh:** a glTF classification mesh. Inside is decided by parity (section 5.3), so it must be watertight, as in 1.x.
- **A frustum** from a point, optionally limited to what the point sees: a depth map rendered at the point, tested like a shadow map. Projected images and sensors are this.

### 3.2 Targets: the mask

```ts
interface ProjectionTargets {
  terrain?: boolean; // default true
  tilesets?: boolean; // default true
  models?: boolean; // default true
  items?: readonly SceneItem[]; // only these scene items, if given
  features?: FeatureFilter; // only these features of them (CS-815), if given
}
```

**On the GPU,** each receiver draw carries one 32-bit target word in its draw record: three bits for its class (terrain, tileset, model) and up to 29 bits, one per named target group that it belongs to. A projection carries a class mask and a group mask. The resolve applies it at a pixel when the pixel's prepass draw matches both: its class is in the class mask, and either the projection names no groups or the draw is in one of them. So "tilesets within scene item X" is the class mask `tileset` with X's group. Classes are fixed per draw; group bits are assigned by the CPU when a projection names scene items, and a world with more than 29 named groups reports the extra ones on `Engine.errors` rather than drawing them wrong.

**Features** (CS-1119's targets name "the scene items or features"): the prepass writes each pixel's feature ID beside its draw index (the vertex stage already computes it for the ID target: _checked_, `surface.slang`, `ids.y`), and a feature filter is a bit in the features' state columns (CS-815), which the resolve reads for the pixel's feature. A filter that changes marks the bit; nothing recompiles.

**It generalizes `ClassificationType`:** `TERRAIN` is `{ tilesets: false, models: false }`; `CESIUM_3D_TILE` is `{ terrain: false, models: false }`; `BOTH` is `{ models: false }`. 1.x had no class for models. The vector path's `clamp` intents map the same way: `"terrain"` is `{ terrain: true, tilesets: false, models: false }`, `"all"` is everything (vector-drawing.md, section 6).

**No stencil bits and no pass timing.** 1.x decides terrain against tiles by drawing classification between the globe and the tiles, with a stencil bit for tiles. Here the resolve knows each pixel's draw, so its class, and the test is exact per pixel, in any pass order, and needs no stencil, which WebGPU's `depth32float` target doesn't have (_checked_, vector-drawing.md, section 4.2).

### 3.3 Inverted: `keep: "outside"`

1.x's `invertClassification` shades every pixel that no classification volume covers, with `invertClassificationColor` (clamping-1x-spec.md, section 4.3). Here a projection set's `keep: "outside"` applies its effect where none of its regions covers the receiver, within its targets: the same word a clip set uses for what it keeps (_checked_, `ClipSet.keep`). So a "highlight what's outside these buildings" set and a "cut away what's outside this box" set read alike. It is per set, not per scene as in 1.x, so two views or two analyses can invert different sets. That's a call, reversible; the names go through the API review (CS-102).

**How it resolves:** the effect applies at strength `1 − c`, with `c` the largest coverage of any of the set's regions at the pixel, so an inverted set's edge is antialiased like any other. An inverted set needs every pixel within its targets resolved, so its views can't skip empty bins (section 4.2), and a dropped bin entry would turn a covered pixel "outside": in an inverted set, overflow is a correctness error, reported as one, not a quiet drop.

### 3.4 Effects

- **Paint:** a mark's color at its coverage (strokes, fills).
- **Image:** texels from an image by a projection: geographic (imagery), planar (decals) or perspective (panoramas). Its alpha is its coverage.
- **Tint:** a color mixed over the receiver, with an opacity (classification, highlight, sensor footprints, the inverted shade).
- **Pick:** whether covered pixels pick the projection's feature (section 8). Any effect can say so.

CS-1119's clip effect (discard, ghost) is the same vocabulary on another mechanism: clips act on the receiver's own geometry and exist already (_checked_, `clips.ts`). A projection never removes a receiver's pixels. Classification that should hide what's outside a region uses a clip set, not a projection.

## 4. The mechanism: a projection buffer

### 4.1 How it works

Each tick, in each view that has projections:

1. **Bins.** A compute pass, with the other cull kernels, puts each visible projection entry (a stroke segment, a fill triangle, a shape, an image's frustum) into every 32 × 32 pixel screen bin its region's box can reach, then sorts each bin by order. A footprint's box runs from the lowest to the highest receiver under it, so a hill or a tower under a road still finds the road: for `"terrain"` targets, the terrain tiles' height bounds under it; for `"all"`, the bounds of every receiver tile it meets. A box that crosses the near plane is clipped there before it's projected. A bin holds a constant number of entries (256 to start). When more ask, the bin keeps the first in order and drops the rest, so what drops is the same from tick to tick rather than whichever atomics came last; drops are counted and reported on `Engine.errors`. A tighter form bins after the prepass, against each bin's range of rebuilt ground points, as tiled light culling does; CS-1334 measures whether it pays.
2. **The depth prepass,** which today runs only for ambient occlusion (_checked_, `scenePasses.ts` `prepassPassBody`: it returns early unless `frame.ambient`), runs whenever the view has projections. Today `frame.ambient` also decides occlusion culling's first-phase depth (_checked_, `occlusionCull.ts`: `firstDepth` is `"prepass"` only when `frame.ambient`), and ambient occlusion is skipped over a pixel count (`shadowBlocks.ts`, `AO_MAX_PIXELS`). So a separate flag, "this view draws the prepass", true for ambient occlusion or projections and not capped by that pixel count, replaces `frame.ambient` in both places; otherwise the second phase's draws would never reach the prepass, and their pixels would take no projections. The prepass writes its normals already (`prepass.normal`), and one more single-sampled target: each pixel's draw index and feature ID, from which the resolve reads the draw's target word and the feature's filter bits (section 3.2).
3. **Parity,** for closed meshes only (section 5.3): a pass after the prepass counts each mesh group's faces behind each pixel.
4. **The resolve,** one compute pass over the view. Each pixel rebuilds its ground point from the prepass's depth, reads its bin, tests each entry's targets against its draw's target word, evaluates the entry's region there, and composes the effects in order. A record (a polyline, a polygon) takes the largest coverage of its entries, so its joins and triangles blend once. It writes the **projection buffer**: a premultiplied color and its coverage, and the feature that picks there (section 8). The loop is bounded by the bin's capacity. The prepass's normal serves effects that depend on the surface's angle: a decal or a projected image fades where the surface turns away from it, and a sensor's footprint can shade by incidence.
5. **Receivers apply it.** In the opaque pass, the surface shader's fragment stage, after the receiver's material and its custom shader (CS-1132) and before lighting, loads its pixel's projection buffer. It applies it only if the pixel's prepass draw is its own draw, and mixes it into its material. That is one load and one compare per fragment.

Nothing draws volumes, and nothing needs a stencil.

### 4.2 Why this one

Section 6 has the measurements. In words:

- **Its cost is bounded by the screen times the bins' capacity, not by the marks' overlap.** Per tick it costs the binning, a small prepass, one resolve over the screen, and the receivers' load, whose cost is unresolved (section 6). The bound has a price: a bin's capacity drops marks where more ask, as many as 43% of entries in the spike's street view at density 4, without level of detail. The same loop in every receiver's fragment shader, drawn depth first, cost 5 to 22 times the buffer without its load, on the one GPU measured, the Apple M2; NVIDIA can't tell yet, and a run there gates CS-1334 (section 12). 1.x's volumes, without a stencil, were cheaper in the overview (about half), about even in the oblique view, and 2.4 to 3.5 times dearer in the street view, where their prisms overlap and fill the screen. So the choice over volumes doesn't rest on cost in every view: it rests on cost that doesn't grow with overlap close to the ground, where users spend their time in a city; on lighting (below), which volumes blending over lit color don't give; and on shapes and marks needing no stencil and no parity. Texture space was cheapest per tick, but its rebuild in the street view took about twice a 60 Hz tick, it held 131 MiB there at its finest, and it bakes pixel widths per tile.
- **It is lit like the ground,** because it changes the receiver's material before lighting, as receiver-side evaluation would. A road on a hill is in the hill's shadow and its ambient occlusion, and the air between the camera and it is the same. 1.x and a plain deferred pass blend over light already computed.
- **The target mask is exact.** The resolve knows each pixel's draw, so its class and groups. No stencil bits, no pass timing.
- **Positions are precise enough.** The prepass's depth is single-sampled `depth32float` with reversed depth (_checked_: it clears to 0), and in the spike, marks rebuilt from depth covered as many pixels as marks evaluated at the receivers' own positions, to 14 pixels in 733,756 in the overview (section 6; counts, not a pixel-by-pixel check).

**What it costs, stated:**

- The resolve runs over every pixel of a view with projections, whether a pixel is covered or not. Bins with no entries can be skipped by an indirect dispatch over the bins that have some; that's a later optimization, measured when it's built.
- A view with projections pays the depth prepass even with ambient occlusion off.
- The prepass is single-sampled, so a projection's edge against a receiver's silhouette is a pixel's, not one of the scene's four samples: at a building's edge over a draped road, the samples of the building and the road share one resolved value, and the receiver that isn't the pixel's prepass draw shows no projection in that pixel. Whether 1.x's are finer is _unverified_: it rebuilds positions from a depth texture copied from its depth buffer (clamping-1x-spec.md, section 4.4), which suggests a pixel's edge too, but how that meets its multisampling wasn't read.
- Memory per view at 1920 × 1080: the buffer (`rgba16float`, about 16 MiB), its pick feature (`r32uint`, about 8 MiB), the prepass's draw index and feature (`rg32uint`, about 16 MiB), and the bins (about 2 MiB).

### 4.3 Lit or unlit

A projection's color is a material change, before lighting, by default: paint and images replace the base color within their coverage; tints mix over it. An `unlit` option mixes the projection's color after lighting instead, in scene-referred light, for marks that should read as in a 2D map whatever the sun does; the resolve writes those into a second buffer, made only in a view that has some. The default follows the owner's rule that the world stays physical, with looks as post stages. That's a call, reversible.

**Receivers drawn unlit.** Some receivers skip lighting: photogrammetry and other tiles drawn display-referred (_checked_, `surface.slang`: a draw's unlit flag, `m.unlit`). On them, a lit projection's color is mixed into the base color they show as it is, and an `unlit` projection is mixed after, in the same display-referred light; the two then look the same. Draping onto such tiles is the main use of `"all"`, so P9 tests it (section 5.1).

### 4.4 Precision and the plane marks are evaluated in

**Marks are evaluated in their record's plane.** The vector design hands over "items in the record's plane (the tile's projection)" (vector-drawing.md, section 6). This design fixes that plane, for draped records: the gnomonic plane tangent to the ellipsoid at the record's origin, on the sphere of the ellipsoid's mean radius of curvature there. The job that builds a record projects its longitudes and latitudes into it, after subdividing edges by their edge type, as fills already do. The resolve maps a ground point `p` into the plane by `q = v_h · R / (R + v_up)`, with `v` its offset from the record's origin in the record's east-north-up frame: one divide, and the point is projected toward the sphere's center, close to its local vertical. An estimate, not a measurement: within 50 km of the origin and 3,000 m above it, the sphere's center and the ellipsoid's normal differ by under a tenth of a milliradian, so the residual is a few decimeters at most. CS-1334 measures it against float64 on the CPU.

- Records' origins reach the resolve camera-relative, through the world's tables, as every draw's do; offsets within a record are float32 meters within 100 km (vector-drawing.md, section 3.1).
- **Pixel widths.** A compute pass has no screen-space derivatives, so the resolve differentiates `q` across a pixel from the depth of its neighbors, and a stroke's width is in screen pixels across the line at a grazing angle too. The spike used a simpler isotropic estimate (meters per pixel from distance alone); section 6 says so.
- **Level of detail** is the source tree's: a vector tile tree gives far bins coarser tiles. The spike had none, so its bins near the horizon are a worst case (section 6).
- **Large fills** can be one entry per record per bin, tested by the coverage kernel's bands (`coverage.slang`: _checked_), instead of one per triangle. That cuts a city block's entries in the spike from eight to one. It's a later optimization, measured when it's built. Its bound changes: an entry can then cost up to `MAX_BAND_PIECES` (256) pieces, so a bin's budget counts pieces, not entries, and a bin over its piece budget drops by order as above.
- **Placement under a curvilinear map.** The resolve has only the drawn point, rebuilt from depth. Where a receiver is placed across a curvilinear reprojection (_checked_, `clips.ts`: sets tested on the true, drawn or curvilinear point), the drawn point isn't in a record's east-north-up frame, and the clip table's tests on the true point don't apply. In the first version, projections skip such receivers and report it on `Engine.errors`, once per receiver; a later form has the prepass write the true point's geographic coordinates. CS-1119's shared vocabulary holds; its shapes are tested on the drawn point only in projections.

### 4.5 The mechanisms not chosen

- **Loops in each receiver's shader** (receiver-side): measured, and the dearest (section 6). It had real advantages: positions from vertices, the scene's four samples at edges, translucent receivers for free, features and curvilinear placement at hand. Section 7 keeps it in reserve for translucent receivers.
- **1.x's volumes, without a stencil:** measured. Their cost follows how much screen the volumes cover, not how many pixels the marks cover, and closed meshes still need parity for an inside test.
- **Texture space for marks:** measured. It is what imagery uses (section 5.2), and what WebGL 2 uses (section 10).
- **Per-pixel lists,** as the translucency compositor builds them (_checked_, `translucentPasses.ts`): a projection's fragments would be appended to lists and composited. Not measured. Something still has to rasterize each projection's region to make its fragments, which is the volumes' cost, plus a node per fragment and a sort; and the lists composite over lit color, as a deferred pass does, so projections wouldn't be lit. Screen bins give the resolve the same per-pixel set of projections without rasterizing them. So this design doesn't measure it; a later need (projections that must sort with translucent surfaces by depth) would reopen it.

## 5. Each source on the mechanism

### 5.1 Draped strokes and fills (CS-1334)

The vector path's draped records become bin entries: a segment or a triangle each, with the record's style resolved per feature (color, opacity, width) as the vector path styles them. The coverage functions: a stroke's distance to its centerline, as the vector design names it (vector-drawing.md, section 6); and a fill as its triangles (the vector path triangulates fills with `earcut`), each with the signed distances to its edges and a bit per edge that says whether the edge is the polygon's outline, so the triangles meet without seams and only the outline is antialiased. That is the spike's form. The vector design's winding number is the per-record form of section 4.4, by the coverage kernel's bands, for a later optimization. **CS-1334 draws `clamp: "terrain"`** (terrain only), which is what MVT (CS-557), Esri feature services (CS-558) and GeoJSON on terrain (CS-1335) need for alpha.1. **`"all"`** (terrain, tilesets and models) uses the same mechanism, but needs footprint boxes from every receiver tile's height bounds and tests on unlit (display-referred) receivers; plan item P9 does it on CS-1334, so alpha.1's path doesn't carry tilesets and models. Until P9, batches that say `"all"` keep CS-261's "not drawn yet" report. The vector design's layer for blending a translucent stroke once per pixel isn't needed for draped strokes: the record's coverage is a maximum in the resolve (section 4.1).

**What a draped stroke can look like, by item:**

- **CS-1334:** widths in pixels or meters (CS-1139's units), color and opacity, and round joins and caps, which are what a maximum of distances to segments gives. No dashes and no casing. MVT in alpha.1 (CS-557) needs no more.
- **P8, on CS-1334 and CS-1329 (dashes and casing):** an entry carries its neighbors (vertices _i_ − 1 and _i_ + 2, as the stroke kernel reads them: vector-drawing.md, section 4.2), so the resolve cuts a segment's body at the bisectors and draws miter, bevel, butt and square ends with the stroke kernel's own functions. Ground dashes read the stored distance along the line plus the piece's phase. Pixel dashes read the on-screen distance at the segment's start, which the vector path's cull already sums per view (vector-drawing.md, section 4.2) and the bin entry carries. A casing is the same record again, wider, earlier in order.

### 5.2 Imagery on tilesets and models (CS-656): texture space

Imagery isn't marks. It covers everything, its resolution is its source's, and terrain already drapes it in texture space: a slice per terrain tile in one texture array, composited by compute from the provider's tiles and reprojected to the tile's grid (_checked_, `globe/GlobeImagery.ts`, `shaders/imagery.slang`). The spike's case against texture space for marks, one baked width per tile for marks drawn in pixels and slices fine enough for them, doesn't apply to imagery, whose texels are the content and whose level follows the receiver's error.

So CS-656 extends the same compositor to tileset tiles and models as receivers. Each receiver tile gets a slice over its geographic rectangle, at the imagery level that matches the receiver tile's geometric error, as terrain's tiles choose theirs (errorRatio 1). A tileset tile up close has a small error, so its slice is sharp up close, which is CS-656's done-when. The receiver maps its position to the slice by a per-tile affine map from its east-north-up plane, precise for a tile's extent, and samples it in the same place terrain samples its imagery. Walls take the texels straight above them, stretched, as a top-down projection does; that's stated, not fixed. Each imagery layer carries targets (section 3.2), so a layer can drape onto terrain only, or onto everything. Slices come from the same pool, so one budget holds terrain's and tilesets' imagery.

### 5.3 Classification (CS-655)

- **Shapes** (boxes, extruded polygons) are bin entries tested by inside tests at the ground point: the clip table's tests (_checked_, `surface.slang` `clipsDiscard`), shared through CS-1119's one primitive.
- **Closed meshes** (glTF classification content, 1.x's classification tilesets and `CESIUM_3D_TILE_CLASSIFICATION`) need an inside test against any watertight mesh. That is a parity count, as 1.x's z-fail stencil counts: draw the mesh's faces with a depth test against the prepass's depth, and count the faces behind each pixel; odd is inside. 2.0 already counts parity without a stencil, for section caps: a pass that toggles one channel per face by blending into two `rgba8unorm` targets, eight faces in all (_checked_, `capPasses.ts`, `layout.ts` `CAP_PARITY_FORMAT`, `surface.slang` `CAP_MAX_FACES`). Classification uses the same kind of pass after the prepass, one channel per mesh group: eight groups in two targets, and up to 32 with eight targets, WebGPU's most color attachments. A view with more mesh groups than its targets hold draws the first in order and reports the rest on `Engine.errors`. An `r32uint` word per pixel toggled with `atomicXor` from the fragment stage would hold 32 groups in one target; CS-655 measures whether it pays. The resolve reads the bits and applies each group's effect in order with the other entries. The prepass is single-sampled, so a mesh volume's edge is a pixel's: the same as 1.x's.
- **Picks and highlights** on reality meshes without feature IDs: a classifying shape or mesh carries its own feature, so a pick on a classified pixel returns it (section 8), and a highlight is that feature's tint, by its state column.

### 5.4 Decals, projected images and sensors (P4, then CS-667 and CS-673)

A decal is a box with a planar projection; a projected image is a frustum from a point. Images live in a texture array in the projections' group, one slice each, with a constant count. An entry carries its image's slice and its projection matrix, and the resolve samples it. A projection limited to what its point sees renders a depth map at the point (a shadow map's pass, with the receivers as casters) and tests against it, as shadows test. Panoramas (CS-667) and sensor footprints (CS-673: "coverage on terrain and tiles from a depth pass at the sensor") are this.

A panorama covers the whole sphere around its point, and a sensor's cone can be wider than 180°, so one frustum and one depth map don't serve either. Those take an omnidirectional projection: the image as a cube map or an equirectangular image, and a cube of six depth maps at the point, as omnidirectional shadows use. P4 builds both forms.

## 6. What was measured

**The spike** (`spikes/surfaceProjection.ts`, Dyno's Lab: `surfaceProjection`) draws the same marks four ways onto a synthetic terrain, with no data and no token, and times each with GPU timestamp queries. Its page states its data, settings and the decision it informs.

- **Data:** terrain from a sum of sines (about ±150 m) over 16 km, in tiles of 33 × 33 vertices chosen as finely as a 256-texel slice needs to keep a texel under a pixel (up to 2,048 tiles). A 4 km city on it: a street grid of 20 m segments, 3 pixels wide (every fifth 6), and four translucent parcels a block. Density 1 has a street every 100 m (29,200 marks); density 4, every 50 m (83,600 marks). No level of detail for the marks: every mark of the city is in every view.
- **Views:** an overview from 4.2 km up, an oblique view from 3.2 km away and 900 m up, and a street view 20 m above a street, looking along it.
- **Settings:** 1920 × 1080, 4× multisampled (revision 3 also 1×), 60° vertical field of view, reversed infinite depth, bins of 32 × 32 pixels holding up to 256 marks, the median of 20 timed runs.
- **The four:** receiver-side (each receiver's fragment shader loops over its bin before lighting); the projection buffer of section 4 (revision 1 timed only its resolve, over the scene's multisampled depth; revisions 2 and 3 add the single-sampled prepass with its draw index and the receivers' load); volumes (a box per stroke segment and, from revision 2, an exact prism per fill triangle, back faces, no depth test, as 1.x draws without the stencil); texture space (a slice per terrain tile in the city, sampled by the receiver).

**The runs,** all on the Mac's Apple M2, through Dyno's Lab:

- `2026-11-25T09-30-04-766Z-apple-metal-3`: the spike's first revision. Its texture-space rebuild wasn't timed (a WebGPU validation error in its timing), and it had the near-plane fault below.
- `2026-11-25T13-00-28-480Z-apple-metal-3`: revision 2, after the outside review. Its multisampled timings are valid; its depth-first rows, its counters and its unmultisampled rows aren't (a pipeline fault, fixed in revision 3).
- `2026-11-25T14-10-47-143Z-apple-metal-3`: revision 3, with no GPU errors. **The verdicts below are this run's** unless a line says otherwise; run 2's valid rows give the same verdicts.

Revision 3 adds what the review asked for: the single-sampled depth prepass with its draw index, timed; the receivers' load of the buffer; receiver-side drawn depth first, as the engine's opaque pass draws (_checked_, `scenePasses.ts`: "Its depth first, then its shading where that depth is"); a footprint's box clipped at the near plane (revision 1 put any box that crossed it into every bin, which was about three quarters of the street view's entries at density 1 and half at density 4); each fill's exact prism for the volumes, as 1.x extrudes a polygon; the slices' rebuild; and every case at 1× as well as 4×, with counters of the receiver's invocations against the pixels the deferred pass resolves.

**Verdicts, per tick, in GPU time, at 4× (the engine's setting):**

- **The projection buffer** is the binning, the prepass, the resolve and the receivers' load. The prepass was small (a sixteenth to a third of the resolve). **The load is unresolved.** At 4× the receiver pass with it ran 2 to 3.4 ms over the plain one in all four oblique and street cases, about one resolve; at 1×, under 1 ms. The spike's load pass wasn't drawn depth first, and at 4× it may have shaded per sample, as the counting shader did; in the overview the plain pass's time was inflated by noise (below). So the ratios below give the buffer without its load, and with it where it was measured, and CS-1334 measures it in the engine.
- **Receiver-side was the dearest by far:** drawn depth first as the engine would, 5 to 22 times the projection buffer without its load across the six cases, and about 6 to 15 times with the load as measured in the oblique and street views. Unmultisampled, its loop alone (drawn depth first, less the plain pass) took about 13 to 24 times the resolve's compute pass, over the same pixels. The counting shader ran four times per pixel at 4× (8,294,400 runs over 2,073,600 pixels in the overview) and once per pixel at 1×, so it did shade per sample when multisampled. That's _unverified_ as to cause, and it isn't the gap: at 1× the gap is as wide. On this GPU, the loop is simply far dearer in a fragment shader than in a compute pass. Why (occupancy, tiled shading's limits on long fragment work) is _unverified_.
- **Volumes** (1.x's, without the stencil, with exact prisms), against the projection buffer: about half in the overview; in the oblique view about a third more than the buffer without its load, and about even with it (0.8 to 0.93); in the street view 2.4 to 3.5 times the buffer with its load, and four to five times it without.
- **Texture space** was cheapest per tick, but its slices must be rebuilt when tiles or marks change, and a rebuild of the street view's 525 slices (131 MiB) took about twice a whole 60 Hz tick, against a twentieth to an eighth of one for the overview's 16 slices (4 MiB). Those counts come from the finest selection, a texel at most a pixel at each tile's nearest point, which is texture space's worst case for memory and rebuilds and its best for sharpness. Even so, without mipmaps nearly every city pixel in the oblique and street views read more than two texels (97% and over), which shimmers; mipmaps add to each rebuild. Pixel widths are baked once per tile.
- **Bins without level of detail overflow at grazing angles.** With the near plane fixed, the overview dropped no entries; the oblique view dropped 7% at density 1 and 31% at density 4; the street view 16% and 43% (its fullest bin asked for 1,632 places against 256). So in those cases the binned mechanisms did less work than the volumes, which drew every mark: in the oblique view, where the two were about even, the buffer's cost is understated, and volumes may be cheaper there. In the street view at density 1, a sixth more work wouldn't close a gap of 2.4 times. Real sources have level of detail; section 4.4's per-record fill entries cut the count by eight for blocks.
- **Agreement, not accuracy:** unmultisampled, the receiver-side shader and the resolve counted 733,742 and 733,756 covered pixels in the overview, from the receivers' own positions and from depth. Those are counts, not a pixel-by-pixel comparison, and agreement between two computations of this spike, not a check against surveyed ground. In the street view the counts can't be compared: the counting shader ran 1.33 times per ground pixel there, though drawn depth first. Its atomics may force a late depth test, which would count hidden fragments, but that is _unverified_.

**Precision:** the machine was shared and busy. The plain receiver pass, which doesn't depend on the marks, varied by a factor of up to about four between cases of the same view, so only the large ratios above are verdicts, and the receivers' loads are left for CS-1334. **One GPU:** the NVIDIA RTX laptop GPU wasn't reachable from this session; "can't tell" is the answer there until CS-1334 measures it.

## 7. Translucency

The translucency compositor draws blended surfaces into per-pixel lists ("exact") or their moments, then composites them over the opaque pass (_checked_, `viewFrame.ts`, `translucentPasses.ts`). Projections join it through their receivers' color:

- **Opaque receivers** apply the projection buffer in the opaque pass, so a translucent surface over a draped road (a glass building, a clip set's ghost) composites over the road as over any ground. That is what the eye should see through glass.
- **Translucent projections** (a fill at opacity 0.45) mix into their receiver's material, once per record (section 4.1). They aren't translucent surfaces of their own, so they add no list entries and change no sort.
- **Translucent receivers** take no projections in the first version: they aren't in the depth prepass, so the projection buffer can't serve them, and the only other form measured, the loop in the receiver's shader, was the dearest (section 6). A translucent tileset with a draped road on it shows the road on what lies under it, not on its own surface. 1.x does classify translucent tiles, and the owner placed them before beta.1 (2026-11-25, Q2: "Before beta.1"). So plan item P7 runs the same evaluation code in the translucent pass's shader before beta.1, its cost measured in Dyno first, since translucent fragments are usually far fewer than opaque ones. Closed meshes classify by parity against the prepass, which translucent receivers aren't in (section 2.1), so P7 must also say how they take closed-mesh classification, or state that they don't.
- **1.x** classifies translucent tiles in a pass after translucency (clamping-1x-spec.md, section 4.1).
- **Point clouds and splats** take projections before beta.1 (Q3; section 2.1, plan item P6); splats don't take closed-mesh classification, a stated difference.

## 8. Picks, rays and shadows

- **Picks.** The resolve writes, per pixel, the feature of the last projection in order whose effect picks and whose coverage there is half or more: the vector design's rule for translucent marks (vector-drawing.md, section 5), whatever the projection's opacity. The receiver writes that feature into the ID target instead of its own. A projection's features take IDs in the engine's one 32-bit feature space (CS-815), as any draw's do, so the ID target needs no new format. The receiver under it is found by a drill pick (CS-669). A classification mesh's bits give its feature the same way.
- **The pick variant's pass** (_checked_, `pickDomain.ts`, `World.pickBundle`) draws the receivers again under the picked pixel to read the hit's position and triangle. A pick on a draped feature reports the projection's feature with the receiver's point and the receiver as what lies under it; CS-1334 tests that the two agree.
- **Rays** (`World.castRays`) hit receivers, not projections. A ray adapter for projections tests the ray's hit point against the same entries on the CPU (the coverage functions get CPU twins, as `trimCovers` twins the trim coverage), so a ray query can name a draped feature. That is declared per render feature (CS-848's rule).
- **Shadows and occlusion.** Projections cast no shadows, write no depth, and occlude nothing: they're part of the receiver's color.

## 9. Where it sits in CS-848's slots, and the owner's questions

CS-848 names a `ground` slot, "onto receivers, as imagery and decals do" (content-source-seam.md: _checked_), and makes `RenderFeature` and its slots public from alpha.1 (CS-841, B). With this mechanism, `ground` isn't a pass that draws color. A render feature in `ground` supplies entries of the built-in kinds (marks, shapes, meshes for parity, images), and its context fills the bins through the seams. The resolve evaluates them, and receivers apply the result. So the public question is whether outside features can bring their own evaluation code.

**Q1. What a render feature may put in the `ground` slot, in alpha.1's public contract.**

- **A.** Entries of the built-in kinds only: marks, shapes, meshes, images, with their effects (paint, image, tint, pick). Outside features describe what to project; they don't add shader code. **Recommended:** it is what every known user needs (vectors, classification, decals, panoramas, sensors), it keeps the resolve's code closed and bounded, and B can be added later without breaking A.
- **B (removed).** A, plus custom Slang evaluation code linked into the resolve. The owner's answer rules it out: public render features take only IR functions and the built-in kinds, so outside Slang never enters the engine's shaders.
- **C.** A pass that draws color after the opaque pass, as 1.x's classification does. It contradicts the mechanism this design chose, so it's listed only for completeness.

**Decided (the owner, 2026-11-25, through CS-1400): "Through IR too".** Public render features (CS-848) take only IR functions and the built-in kinds, and engine-internal features keep native Slang. So Q1 = A: the `ground` slot takes entries of the built-in kinds only. CS-848's documentation of the slot says so.

**Q2. Do translucent receivers take projections at 1.x parity (beta.1), or later?** 1.x classifies translucent tiles in a pass after translucency (clamping-1x-spec.md, section 4.1); this design's first version doesn't (section 7).

- **A.** P7 lands before beta.1: translucent receivers evaluate their bins in their own shader in the translucent pass, measured first in Dyno on a translucent tileset over a draped city, with its cost per translucent fragment stated. **Recommended:** 1.x users who drape onto translucent photogrammetry or classify a ghosted model would otherwise lose it, and translucent fragments are usually few, so the loop the spike found dear runs on far fewer pixels.
- **B.** After beta.1, listed as a difference from 1.x until it lands.

**Decided (the owner, 2026-11-25): "Before beta.1".** P7 lands before beta.1, with its cost measured in Dyno first, and answers closed-mesh classification for translucent receivers (section 7).

**Q3. Do point clouds (and Gaussian splats) take surface projections, such as classification, before beta.1?** 1.x classifies point clouds (section 2); 2.0 draws point clouds from CS-276 and splats from CS-277, and section 2.1 designs their receiver side.

- **A.** Point clouds before beta.1, at 1.x's parity, and splats with them if the same receiver path fits. **Recommended:** 1.x users classify scanned point clouds (its gallery has the case), and section 2.1's point path adds one pass over the view and a load per point.
- **B.** After beta.1, with the differences stated.

**Decided (the owner, 2026-11-25): "Before beta.1".** Point clouds reach 1.x's parity; splats come with them "where the same receiver path fits, the rest a stated difference". That the closed-mesh limit falls under "the rest" is this design's finding under that rule (section 2.1), not the owner's answer. P6 builds section 2.1 before beta.1.

## 10. WebGL 2

Vectors are optional and declared on the WebGL 2 renderer (_checked_, vector-drawing.md, section 10). Without compute there are no bins each tick. When that renderer supports draping:

- **Draped marks use texture space,** a slice per terrain tile drawn by render-to-texture, as its imagery is. Pixel widths are baked per tile, so they're right near the tile's center and drift across it, and slices rebuild when tiles or marks change (section 6's texture-space findings apply). That's a stated difference, a call, reversible.
- **Shapes** use a list per view built on the CPU, of the few shapes in view, in a data texture.
- **Closed meshes** use the stencil, which WebGL 2 has (`DEPTH32F_STENCIL8`), as 1.x does.

## 11. GPU safety and limits

- Every loop is bounded by a constant (a bin's capacity, the boxes' corners, a bin sort's passes), every index clamped, as the spike's kernels are.
- Bins are sized per view: at 1920 × 1080, 2,040 bins of 256 entries are about 2 MiB. Dropped entries are counted and reported once per view on `Engine.errors`.
- **The binding budget.** The receivers' shader gains three or four textures (the projection buffer, its pick feature, the prepass's draw index, and the `unlit` buffer in a view that has some) and no storage buffers. The resolve binds the bins, the entries' table, the records' table, the images' array and the prepass's targets. Storage buffers per stage are what broke before (gpu-limits-and-capacities.md: _checked_, as the vector design notes), so the first build item counts the resolve's and the surface shader's against the `base` profile before it adds anything, and packs the bins' counts and entries into one buffer if needed.
- The kernels are Slang (AGENTS.md), and each is read in its Metal output (`scripts/dumpMsl.mjs`) before its first browser run.

## 12. Risks

- **One GPU measured.** The spike ran on the Mac's Apple GPU only (section 6). An NVIDIA laptop GPU may rank the mechanisms differently, and the loop-against-compute gap (section 6) has no verified cause, so it may be Apple's alone. So a `dyno lab surfaceProjection` run on an NVIDIA GPU is a gate before CS-1334 starts (plan, section 2). It reopens this choice if receiver-side, drawn depth first, costs at most twice the projection buffer with its load in all four oblique and street cases (both densities) at 4× there; some cases within twice are reported but don't reopen it alone, and the 1× rows don't count, their load being noise: at that cost, receiver-side's gains (translucent receivers, points, features and curvilinear placement at hand, the scene's four samples at edges) would outweigh the difference.
- **The resolve's fixed cost.** It runs over every pixel of a view with projections. A view with one small decal pays for the whole screen until bins with no entries are skipped (section 4.2).
- **The prepass when ambient occlusion is off.** A view with projections pays for it; its cost is the depth-only draw of what the view culled, measured by CS-1334.
- **Long loops in fragment shaders.** The spike's counting shader ran per sample at 4×, and the same loop cost many times more in a fragment shader than in compute even unmultisampled (section 6), both for reasons _unverified_. If either holds for other engine shaders that loop over storage buffers, it costs them too; that's for the shaders' owners to measure, and section 7's translucent receivers meet it first.
- **Dense bins.** Without level of detail, the spike's oblique and street views dropped up to 43% of bin entries at density 4 (section 6). Real sources have it; the counters say when they don't, and section 4.1's tighter binning after the prepass is the next step if they do.
- **Differences from 1.x before beta.1:** translucent receivers and point clouds take no projections until P7 and P6 land, both placed before beta.1 by the owner (Q2, Q3). After them, two may stay: splats aren't classified by closed meshes (section 2.1), and translucent receivers may not be either, which P7 settles.
- **Watertight meshes.** Parity needs closed meshes, as 1.x's stencil does. A mesh that isn't closed classifies wrongly along its open edges.

## 13. Items this affects

- **CS-1334** builds the mechanism (bins, the prepass's draw index, the resolve, the projection buffer and the receivers' load) with draped strokes and fills on terrain as its first source (plan, section 3); `"all"` follows in P9.
- **CS-276 and CS-277:** their receiver side (section 2.1), through P6, placed by Q3.
- **CS-655:** shapes in the bins and meshes by parity (section 5.3).
- **CS-656:** imagery slices per receiver tile (section 5.2).
- **CS-667, CS-673:** images and frustums with a depth map at the point (section 5.4), through plan item P4.
- **CS-848:** the `ground` slot's meaning, Q1.
- **The depth prepass** (`scenePasses.ts`): it runs when a view has projections, not only for ambient occlusion, and writes each pixel's draw index.
- **CS-1118:** a projection's order is its draw layer's order.
- **CS-1119:** projections share its vocabulary; `keep: "outside"` is inverted classification.
- **vector-drawing.md, section 6:** the record's plane for draped records is fixed here (section 4.4).
