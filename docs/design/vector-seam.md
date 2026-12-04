# An algorithm-neutral vector seam: the language says what to draw, the engine decides how (design, 2026-11-30)

**What this holds:** The design CS-1461 asks for. It extends [vector-drawing.md](vector-drawing.md) (CS-258) into a seam with three layers:

- what the styling languages and cesium-runtime hand over, in geometric meaning only;
- a neutral contract of records and paint;
- the engine's drawing algorithms, which stay private.

It covers curves and patches as well as lines, how the engine chooses an algorithm per record, where each stage runs (CPU or GPU) and why, a Lab parity suite that compares algorithms, and where CS-1333 (the glyph spike) fits. It also answers two things the brief adds:

- the paint contract under the owner's CS-1671 A: content styling is declarative, and Slang and WGSL are for trusted code only;
- where records are built from feature rows (CS-261's V4): the engine is the recommendation, and the choice is the owner's (sections 9 and 14).

**Read first:** "The seam at a glance" (section 1), "The paint contract" (section 4.3), "Where records are built" (section 9) and "What this changes" (section 13).

**What it read.** Main at `114443acb0`, 2026-11-30. A claim about existing code or documents is marked _checked_ (read on that commit, in the file named) or _unverified_. Outside facts are in section 15, each with its URL and the date it was read. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Exists_: built on main, _checked_.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Proposal_: an algorithm or change that waits on a spike or measurement named beside it.
- _Decided_: the owner answered, and the item says which.

**Its inputs:**

- CS-1461's done-when, with the owner's words of 2026-11-28: "how might we design this system to give us flexibility in the engine to render vectors with different algorithms and innovate under the hood, while maintaing the styling expressivity in the language?", "maybe there's a different representation that a different rendering algorithm would want (SDFs, for example?)", "i'm very interested in what of this can live in the GPU", and "make sure that seam allows for curve types in addition to lines too, would be good to support various curves and patches, maybe leaning on our b-rep stuff".
- The owner's CS-1671 A (2026-11-30): content and third-party styling is declarative only; Slang and WGSL are for trusted code (the engine's own authoring, and a host application's own custom shaders under CS-1460). It reverses CS-1462; CS-1463 is dropped.
- [vector-drawing.md](vector-drawing.md): records (section 3.1), streams per kind (3.2), the kernel interface (3.3), the kinds (4), draping's hand-over (6).
- [breps-and-geometry-queries.md](breps-and-geometry-queries.md) (CS-309): the render B-rep form, "Step 5 redirected" (patches and trims on the GPU), and "Sequencing with the vector design".
- [wgsl-input.md](wgsl-input.md) (CS-1458 A, CS-1460 A): what the engine takes (section 3), validation (4), inside cesium-runtime (6).
- [styling-runtime.md](styling-runtime.md): viewer inputs (section 4.3), output primitives (4.4), rates (5), execution (6), labels (7).
- [shaders.md](shaders.md), step 5: the custom shader contract (`FragmentInput`), whose counterpart this note's vector inputs are.
- [surface-projection.md](surface-projection.md) (CS-654): the projection buffer and its screen bins, which take draped vector records.

**Not decided here** (the owner's scope fence):

- The tile decoding move into cesium-runtime (CS-1649). Section 9 holds whichever side decodes.
- Cesium Native (CS-1457).
- The declarative styling language (CS-1672). This note says what its paint must compile to, not how a style says it.
- Label shaping, candidates and collision (CS-1650's items).
- Draping's mechanism (CS-654 chose it; CS-1334 builds it).

## 1. The seam at a glance

```text
 layer 1: what to draw                 layer 2: the neutral contract          layer 3: how (engine-private)
 (geometric meaning)                   (records + paint)                      (algorithms)
 -------------------                   ---------------------------            ----------------------------
 styling languages                     records:                               A1 expanded geometry with
   (declarative, CS-1672) --+            exact curve source per mark  --+        analytic edges (exists)
 cesium-runtime:            |            coverage function per mark     |     A2 coverage kernel, per pixel
   front ends, generators,  +-> marks:   precision splits, feature rows +-->     (exists for trims)
   shaping, discrete        |   paths,   the record's draw layer        |     A3 distance fields (proposal,
   results (CPU, columns)   |   strokes, paint:                         |        CS-1333)
 FeatureSink rows,          |   fills,     paintMain(VectorInput) WGSL  |     A4 compute binning (proposal)
   B-rep forms, overlays ---+   clips,     from: the runtime's writer   |     A5 patch dicing (exists,
                                layers,    (declarative styles), the    |        B-reps)
                                paint      engine (built-in), the host  |
                                           (validated, CS-1460)         +-- each declares: kinds, curve
                                                                            types taken or converted (with a
                                                                            screen-space bound), vector inputs
                                                                            given exactly or within a bound
```

| Part                                                                                   | Status                         | Where          |
| -------------------------------------------------------------------------------------- | ------------------------------ | -------------- |
| Three layers: marks, the neutral contract, private algorithms                          | Design                         | Sections 3–5   |
| Records carry each mark's exact curve type, and keep it for snaps, measures and picks  | Design                         | Section 4.1    |
| Curve pieces are the B-rep form's `BezierCurves`; patches are its spans                | Design                         | Section 6      |
| The curve and trim contracts are the B-rep form's, not new ones                        | Design (CS-309's ask)          | Section 6.1    |
| Paint is one WGSL function over a fixed, versioned set of vector inputs                | Design                         | Section 4.3    |
| Content's paint is declarative, compiled to WGSL by cesium-runtime's writer            | Decided (CS-1671 A); placed    | Section 4.4    |
| Trusted paint: the engine's built-ins and the host's own (validated) WGSL              | Decided (CS-1460 A, CS-1671 A) | Section 4.4    |
| Discrete results (show, filter, category) never come from paint                        | Design                         | Section 4.5    |
| An algorithm per record by what paint reads and the device; per item by size on screen | Design                         | Section 7      |
| CPU or GPU per stage, each with its reason                                             | Design                         | Section 8      |
| Records are built in the engine; cesium-runtime hands over output-primitive rows       | Recommended; for the owner     | Sections 9, 14 |
| The Lab's `vector-algorithms` parity suite                                             | Specified here                 | Section 10     |
| CS-1333 chooses glyphs' algorithm per size class                                       | Framed here                    | Section 11     |
| Whether the vector inputs are public before beta.1                                     | Open: for the owner            | Section 14     |

## 2. What exists today

All _checked_ on `114443acb0`:

- **The kernel interface** (`vector/kernels.ts`, CS-261's V1): four kinds (`point`, `stroke`, `fill`, `glyph`), four stages (`cull`, `style`, `expand`, `cover`), and four bind groups in fixed places (`KIND_GROUPS`: the view, the world, the kind's lists, the style). `kindPipelineLayout` records every layout, and `test/vectorKernelBudget.test.ts` counts storage buffers per stage against the `base` profile. `StyleGroup` holds a style's uniforms in one buffer at binding 0. Nothing in it names an algorithm: a kind has one set of pipelines.
- **Strokes** (`vector/StrokeSet.ts`, `StrokeCuller.ts`, `strokes.slang`, `strokeCull.slang`, `strokeGeometry.ts`; V2). Positions are float64 meters within 100 km of the set's origin, stored as float32 from it. A vertex's anchor is four floats: its position from the origin, then its distance along the line from the line's start, in meters, which `StrokeSet.setLines` writes (`anchors[v * 4 + 3]`) and `strokeCull.slang`'s header documents. Its properties are two words, its feature row and its flags (`STRIDE` 2). No shader reads the distance yet; dashes (CS-1329) will. The vertex stage expands each segment into 30 vertices (a body, two end fills, a six-triangle fan for joins and round caps), with each corner's distances in pixels to the shape's own outer edges (`edge`, positive inside). The fragment's coverage is `clamp(min(edge) + 0.5, 0, 1)`. Opaque strokes write it as the sample mask; translucent ones go through a layer with the `max` blend operation. The style is one uniform block per set (`StrokeStyle`: color, width, miter limit, join, cap, unit), so nothing is data-driven per feature yet. The feature ID is the record's first ID plus the vertex's row.
- **Fills** (`vector/fills.ts`, V3): `triangulatePolygon` cleans and unwraps rings, subdivides edges and then triangles to a chord tolerance (100 m by default), with `earcut` behind that one function, and runs as a worker job (`FILL_TRIANGULATE_JOB`). `fillOutlines` makes stroke lines that skip a tile's edges. Fills aren't drawn yet.
- **Points** (`vector/PointSource.ts`, `VectorLayer.ts`, `VectorStyle.ts`, `points.slang`): a style compiles to five WGSL functions (`styleShow`, `styleSize`, `styleColor`, `styleShapeAt`, `styleOffset`), data-driven per point. The cull splats what's tiny (`splatBelow`).
- **The coverage kernel** (`shaders/coverage.slang`): the winding number of a ray along +x over monotone, non-rational quadratic pieces in horizontal bands, after Slug (Lengyel, JCGT 2017), with a plus-shaped dilation for antialiasing. It returns the winding, the distance in x to the nearest crossing, and whether the taps along y could change it. `MAX_BAND_PIECES` is 256. B-rep trims are its one user (`brep/gpuTrims.ts`, with the float64 twin `trimCovers`).
- **Patches** (`shaders/patch.slang`, `dice.slang`, `brep/gpuPatches.ts`): a 48-word span per (face, Bézier patch or analytic piece), evaluated in the vertex stage by analytic formulas or by de Casteljau in homogeneous coordinates (rational Béziers of degree 1 to 7), diced per view by screen-space error.
- **Feature rows** (`source/types.ts`, `FeatureBatch`): `geometry` (point, line, polygon, label), float64 `positions` in EPSG:4979 or EPSG:4978, `offsets`, `holes`, `text`, property columns, `clamp`, and the batch's feature IDs. Only straight segments: no curve type. `source/sinks.ts`'s header still names CS-557 as the features' renderer half.
- **Viewer inputs** (`styling/viewerInputs.ts`, CS-1206): a declaration versioned `cesium-viewer-inputs/0.1`, with cadence, side and unit per input, and refusal by name. The vector inputs below version the same way.
- **The custom shader's fragment input** (`shaders/cesium.slang`, `FragmentInput`): positions in model, eye and world coordinates, normal, texture coordinates, color, `featureId`, screen pixel, time, attributes, metadata, instance values and clip results. Its version is the engine's own: the boundary's description is carried with compiled output and checked by the linker (shaders.md, step 5).
- **Picks** go through the pick query service (CS-1607) and one encode seam (`RenderDevice.encodePicks`, CS-1608). Vector marks write the ID target as every draw does.

## 3. Layer 1: what to draw

What the styling languages, cesium-runtime and the engine's own producers hand over. It is the runtime's output primitives (styling-runtime.md, section 4.4: `polyline`, `fill`, `glyphRun`, `mesh`, `instance`), stated in geometric meaning only. Three parts below aren't in section 4.4's first set: curve-typed pieces in a path, clips, and patches. Each is a _proposed addition_ to that list, as `point` already is (styling-runtime.md, section 12, settles the list with the spec). **It never names pixels, atlases, triangles, bands or sample counts.** A width in pixels is a unit of the mark's meaning (a cartographer's line weight), not a rendering detail, so it is allowed; a triangle is not.

| Part                | What it says                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Path**            | A sequence of pieces, each of one exact curve type (section 6), in a named CRS, float64. Open or closed. Each piece keeps its source's identity (a feature, a B-rep edge, a glyph's contour). Curve types other than segments: a proposed addition to section 4.4.  |
| **Stroke**          | A path drawn along: width with its unit (pixels, paper millimeters at a reference scale, ground meters; CS-1139), join (miter with its limit, bevel, round), cap (butt, square, round), dash pattern with each length's unit, and an optional offset from the path. |
| **Fill**            | A closed path or a set of them, with a winding rule: nonzero or even-odd.                                                                                                                                                                                           |
| **Clip**            | A fill used to limit other marks in its layer, with its own winding rule. A B-rep face's trim is a clip in (u, v). A proposed addition to section 4.4.                                                                                                              |
| **Patch**           | A surface mark: a Bézier or NURBS surface, or a trimmed face of the render B-rep form, for marks that are surfaces. A proposed addition to section 4.4.                                                                                                             |
| **Glyph run**       | Glyphs by font and glyph ID, with their placement (CS-1326). A glyph's outline is a path; whether it is drawn as one is the engine's choice (section 11).                                                                                                           |
| **Point**           | A symbol at a position: a path in symbol units, or an image. A proposal to section 4.4's list (styling-runtime.md, section 12, item 12), as vector-drawing.md already says.                                                                                         |
| **Layer and order** | The draw layer (CS-1118: layer, depth mode, order) and the order of marks within it.                                                                                                                                                                                |
| **Paint**           | What fills a covered pixel: a declarative paint from a style (section 4.4), or a trusted paint function named by the host.                                                                                                                                          |
| **Feature key**     | Every mark's feature, as today's rows carry it (CS-815).                                                                                                                                                                                                            |

Each row also carries the style's discrete results as columns (section 4.5) and the clamp intent (`none`, `terrain`, `all`), as `FeatureBatch` does.

## 4. Layer 2: the neutral contract

### 4.1 Records

A record stays what vector-drawing.md, section 3.1, makes it: one batch of one kind from one source chunk, the unit of culling, upload, eviction and level of detail. The seam adds three things to it:

- **The exact source of each mark,** by curve type (section 6), kept on the CPU in float64 beside the record: the path's pieces as the producer handed them, or the B-rep entity they came from. Snaps, measurements and picks go back to it, as B-rep picks already go back to the face's (u, v) and a float64 evaluation (breps-and-geometry-queries.md, "Exact queries"). The GPU form is whatever the record's algorithms need (section 5); the exact source never depends on it.
- **A coverage function per mark,** evaluable at any point of the record's plane:
  - a stroke: the signed distance to the stroke's outline (the distance to its path minus half its width);
  - a fill or a clip: the winding number under its rule, and the signed distance to its outline;
  - a glyph: its outline's fill;
  - a patch: its trim's winding number in (u, v).

  This is vector-drawing.md's section 6 hand-over to draping, made general: every algorithm approximates these functions, and the parity suite measures how closely (section 10).

- **The paint** it draws with, and the vector inputs that paint reads (section 4.3).

The precision splits stay as section 3.1 of vector-drawing.md sets them (positions within 100 km of the record's origin; pieces of at most 16 km of length; one neighbor repeated at each split). They are the engine's, since they follow from storing float32 offsets from a float64 origin, and they don't change a mark's meaning (section 9).

### 4.2 The vector inputs

The fixed set every paint reads, the vector counterpart of `FragmentInput`:

```ts
// WGSL, as the cover stage hands it to paint (a sketch)
struct VectorInput {
  paint: vec2f,      // position in paint space (below), float32 from the record's origin
  coverage: f32,     // 0 to 1: how much of this pixel or sample the mark covers
  distance: f32,     // signed distance to the mark's edge, pixels; negative inside
  along: f32,        // a stroke's distance along its path from the start, meters
  alongPixels: f32,  // the same on screen, pixels (pixel dashes)
  feature: u32,      // the feature's row in the record's feature table
};
```

- **Paint space** is declared per record. For a mark on the ground or in 3D: meters in the record's plane, the gnomonic plane tangent to the ellipsoid at the record's origin, as surface-projection.md, section 4.4, chose for draped records. For a screen-sized symbol or glyph: the mark's own units (symbol units, em). For a patch: its (u, v). A paint reads one kind of paint space; a record whose kind differs refuses it by name (section 7.3).
- **The feature row** reaches the feature table and its columns through the generated accessors wgsl-input.md, section 3.1, declares (`feature.<name>`), and the per-feature `StyleOutputs` (color, opacity, show, size, offset; CS-1205), which the style stage already wrote.
- **Viewer inputs** (`time.seconds`, `view.metersPerPixel`) are read by name, from CS-1206's declaration, as any stage reads them.

**How it versions.** As the viewer inputs do: a version string, `cesium-vector-inputs/0.1`. A minor version only adds fields; it never changes a field's meaning or unit. A paint declares the version it was written against and the fields it reads. The engine refuses, by name, a paint that reads a field its own version lacks, and a paint of another major version. Like `FragmentInput`, the struct is an ABI the engine links by name, so a field is added at the end. Whether it is public before beta.1 is the one question for the owner (section 14).

### 4.3 The paint contract

A paint is one WGSL function the engine links by name into an algorithm's cover stage:

```ts
// what any producer hands, beside its WGSL (a sketch)
interface PaintDeclaration {
  readonly version: "cesium-vector-inputs/0.1";
  readonly entry: string; // "paintMain": fn(in: VectorInput, style: StyleOutputs) -> vec4f
  readonly reads: Readonly<
    Record<VectorInputName, "exact" | { within: number }>
  >;
  readonly reach: number; // pixels it paints outside the edge (a halo); 0 for none
  readonly space: "plane" | "symbol" | "surface";
}
```

- It returns linear color and opacity (straight alpha, CS-1141). The algorithm multiplies by its coverage and writes the target: the sample mask for opaque marks, alpha for translucent ones. Paint never writes depth, IDs or the sample mask.
- **`reads`** says which inputs it uses, and for each whether it needs it exactly or within a stated bound (in the input's unit). The engine checks the declaration against the WGSL: a field read but not declared is refused by name. It drives the choice of algorithm (section 7).
- **`reach`** is how far outside the mark's edge the paint draws (a halo, a glow). Each algorithm grows its cover by that much: A1 expands its geometry further, A2 dilates further, and A3's field range must cover it, or A3 isn't a candidate.
- **One shape for every producer,** so an algorithm never knows who wrote the paint. Dashes, gradients along a line, patterns, halos and the solid color are all paints. Today's `StrokeStyle` color is the built-in solid paint.

### 4.4 Who writes paint, under CS-1671 A

The owner's answer splits paint by trust. The contract above holds both halves, because both end as the same WGSL function and declaration:

- **Content and third-party styling is declarative** (CS-1671 A). A style's paint arrives as part of a declarative style (CS-1672 designs the language). **It becomes WGSL in cesium-runtime's WGSL writer** (wgsl-input.md, section 6.3), from the runtime's private tree, as a `paintMain` function and its `PaintDeclaration`, in the same job that writes the style stage, once per style and schema pair. The writer emits only constant-bounded loops and clamped indices by construction, and its tests run every output through the validation's checks (wgsl-input.md, section 4). Its stages are marked internal and aren't validated again at run time (wgsl-input.md, section 3.1, "Who made it"). So content never carries WGSL, and a style's expressiveness is whatever the declarative language can say about these inputs.
- **Trusted paint is WGSL** written by:
  - the engine, in Slang compiled offline: the built-in paints (solid, dash patterns, line gradients, image patterns), beside `strokes.slang`;
  - a host application's own code (CS-1460 A): hand-written WGSL, slangc's offline output, or the page's own Slang compiler, all validated by the shader module (wgsl-input.md, section 4), exactly as a custom shader is. A host paint is named by the host's code, never by content.
- **Custom shaders still compose after the style stage** (CS-1132). A host's custom shader on a vector record is a host paint.
- **Fetched content never supplies paint WGSL** under CS-1671 A. A tileset's, a feature service's or any fetched style's paint is declarative and goes through the runtime's writer; WGSL that content tries to carry is refused, not linked. CS-1587's question has narrowed to that refusal and to what content may still reference (its scope note of 2026-11-30); it can't open a path for content's paint.

### 4.5 Discrete results stay out of paint

`show`, `filter` and `category` are a style's discrete results. They are evaluated by cesium-runtime on the CPU, by columns over the feature table (wgsl-input.md, section 6.4), and uploaded as columns. The GPU cull reads the same `show` column; no shader recomputes it from a float expression. So a pick, a label, a query and the drawing all read one answer (section 8). Exact agreement between CPU and GPU evaluation for discrete results is the declarative language's semantics (CS-1672's done-when). A paint that returns opacity 0 hides nothing from picks: picks follow the algorithm's coverage (vector-drawing.md, section 5), so a pick in a dash's gap returns the line. That is a stated behavior, cheap to change.

## 5. Layer 3: the algorithms

Each algorithm is private to the engine. Each implements cull, expand and cover (vector-drawing.md, section 3.3) for the kinds it handles, through the same four bind groups, and declares:

- the kinds and slots it draws, and the devices it needs;
- the curve types it takes directly and those it converts, with each conversion's bound in screen pixels (section 6);
- for each vector input: exact, approximate within a bound, or not provided.

"Exact" means exact for its curve form after any conversion: a coverage computed exactly over quadratic pieces fitted within ε of a cubic is exact for the pieces and within ε of the cubic. A stated bound is a design target until the parity suite (section 10) measures it on each GPU; before that, "can't tell" is the honest answer.

### A1. Expanded geometry with analytic edges (exists; the WebGL 2 form)

What strokes do today, and what fills will do: the CPU or the vertex stage expands marks into triangles, each corner carrying its distances to the mark's outer edges, and the fragment's coverage comes from the interpolated distance.

- **Kinds:** strokes (exists, V2), fills (triangles from `earcut`, exists as a job; drawing with each triangle's signed distances to its edges and an outline bit per edge, as surface-projection.md, section 4.4, chose for draped fills: design), points (today's six-vertex quads, exists).
- **Curves:** segments directly. For strokes, quadratic pieces are refined to segments in the cull (vector-drawing.md, section 4.2), and everything else converts to quadratic pieces first (section 6.2). Fills are triangulated on the CPU at load, so a fill's curved outline is flattened to segments in that job, before `earcut`, at a tolerance tied to the screen (section 6.2); the cull never sees a fill's pieces.
- **Inputs:**
  - `paint`: exact on a planar record (attributes interpolate exactly over a planar triangle); on the ellipsoid, within the fill's chord tolerance.
  - `distance`: exact on a straight segment's body, where the distance is affine across each triangle; approximate in round joins' and caps' six-step fans, by the fan's polygon error (to be measured, section 10).
  - `coverage`: from `distance`, so a one-pixel box filter approximated by a ramp; exact for a straight edge only where the ramp equals the area covered.
  - `along`: exact along a segment's body, from the distance stored per vertex (exists: the anchor's fourth float, section 2; the vertex stage passes it on with CS-1329); inside a join's wedge it is the vertex's distance.
  - `alongPixels`: from the cull's prefix sum (CS-1329, design); under WebGL 2, the ground distance scaled at the anchor (vector-drawing.md, section 10), a stated difference.
  - `feature`: exact.
- **Devices:** every WebGPU device, and the only form on WebGL 2 (no compute: the cull runs per record on the CPU).
- **Cost:** vertices grow with the mark's segments and joins, not its pixels, so it suits long thin marks and many small ones.

### A2. Coverage per pixel by the coverage kernel (exists for trims; a proposal for fills, glyphs and clips)

One quad per mark in its plane; each fragment computes the winding number over the mark's monotone quadratic pieces in its band (`coverage.slang`).

- **Kinds:** fills and clips with curves, glyphs, B-rep trims (exists), small fills where triangulation's vertex count costs more than its pixels.
- **Curves:** monotone, non-rational quadratic pieces directly (exists); segments as degenerate quadratics. Rational quadratics (conics, circular arcs) directly as a proposal: for weights w₀, w₁, w₂ and a row y, the crossing solves Σ wᵢ (yᵢ − y) Bᵢ(t) = 0, still one quadratic in t, so the winding test stays exact at a few more operations per piece and a version of the words that adds the weights (vector-drawing.md, section 4.4, allows a new version). Cubics, NURBS and the rest convert (section 6.2).
- **Inputs:**
  - `coverage`: the winding number is exact for the pieces; the antialiased edge is the plus-shaped dilation's, approximate.
  - `distance`: today only the distance in x to the nearest crossing, which is never less than the true distance. For a locally straight edge at angle α to the x axis the true distance is that times |sin α|, so it is a bound, not a distance. A Euclidean signed distance needs the closest point on each piece of the band (one cubic to solve per piece, bounded by the band's cap): a proposal, for its spike.
  - `paint`: exact (it is the quad's plane).
  - `along`, `alongPixels`: not provided; A2 doesn't draw strokes. An analytic stroke kernel by distance to each quadratic piece is a later proposal, after the spike above.
  - `feature`: exact, per mark.
- **Devices:** every WebGPU device; on WebGL 2 the bands come from a data texture (vector-drawing.md, section 10).
- **Limits:** a band with more than `MAX_BAND_PIECES` (256) pieces falls back to A1, as trims fall back today.
- **Cost:** grows with pixels times pieces per band, so it suits few, large, curved marks.

### A3. Signed or multi-channel distance fields (a proposal; CS-1333 measures it for glyphs)

A field per glyph or symbol, sampled from an atlas; coverage and distance come from the sampled distance. A multi-channel field keeps sharp corners that a single-channel one rounds off, by taking the median of three channels (msdfgen's README, section 15).

- **Kinds:** glyphs and point symbols at small and middle sizes. Not strokes or fills of map geometry: a field is per shape, and map geometry is unique per feature.
- **Curves:** none at draw time. The field is generated from the outline (any curve type, evaluated exactly in float64 when the field is built).
- **Inputs:**
  - `distance`: approximate, within the field's resolution, and only within the field's range (its distance range in pixels at the drawn size). msdfgen states the range on screen must never be below 1 pixel and that antialiasing will probably fail below 2. Beyond the range there is no distance at all, so a paint's `reach` must fit inside it.
  - `coverage`: from `distance`.
  - `paint`: exact (the quad's symbol space).
  - `along`, `alongPixels`: not provided.
  - `feature`: exact, per glyph or symbol.
- **Devices:** every WebGPU device and WebGL 2 (a texture sample).
- **Costs:** an atlas per font, generated once (a CPU job, section 8) and held in the style group; a halo is nearly free, since it is one more threshold on the same sample.

### A4. Compute binning and rasterization (a proposal)

Marks are flattened, binned into screen tiles and rasterized per tile in compute, then composited. Prior art: Vello's compute renderer, whose WGSL stages run from path-tag prefix sums through flattening, binning, tile allocation, path counting, backdrop and coarse rasterization to fine rasterization, on 16 × 16 pixel tiles (section 15). Its README now calls that renderer experimental and points production GPU use to `vello_gpu`, which prepares paths on the CPU, rasterizes and composites on the GPU, and runs on WebGL 2 without compute shaders, sharing a "sparse strips" form with its CPU renderer (section 15). Its stroke expansion (Levien and Uguray, 2024) runs in a compute shader and writes line or circular arc segments, by an Euler-spiral method (section 15).

- **Kinds:** 2D content without a depth test: the `overlay` slot (screen overlays, decorations, a host's annotations), and draped marks. The surface projection already bins draped entries into 32 × 32 pixel screen bins and resolves them per pixel (surface-projection.md, section 4), so A4 would be its general form, not a new pass.
- **Curves:** segments directly (or arcs, after stroke expansion); everything else is flattened in compute by screen error.
- **Inputs:** `coverage` as an area per pixel, approximate within the flattening's bound; `paint` exact; `distance`, `along` and `alongPixels` not provided by the binning itself and would need extra per-segment work; `feature` exact.
- **Devices:** compute (WebGPU only) for the compute form; the sparse-strip form might reach WebGL 2. Neither is measured here.
- **Why not for 3D marks:** it rasterizes a 2D image without a depth test per mark, so marks in the opaque and translucent slots keep A1 and A2.

### A5. Patches diced by screen-space error (exists, for B-reps)

The B-rep path: spans diced per view on the GPU, evaluated in the vertex stage, trimmed per pixel by A2 in (u, v).

- **Kinds:** patch marks: Bézier and NURBS surfaces, and trimmed faces.
- **Curves and surfaces:** rational Bézier patches of degree 1 to 7 and the analytic surfaces directly; NURBS split into rational Bézier patches by the loader, exactly (breps-and-geometry-queries.md, "One render b-rep form").
- **Inputs:** `paint` is the face's (u, v), exact (relative to the rectangle's corner, as the varying carries it today); `coverage` is the trim's (A2); `distance` is the trim's distance in x, a bound as in A2; `feature` exact; `along` not provided.
- **Devices:** WebGPU (the dice is compute). WebGL 2 is the B-rep plan's question, not this note's.

## 6. Curves and patches

### 6.1 The curve types, and what B-reps and vectors share

**Record pieces are `BezierCurves`,** the B-rep form's curve contract (`brep/form.ts`, _checked_), not a new one: rational Bézier segments of degree 1 to 3, each with its degree, its first control point, and homogeneous float64 points (x·w, y·w, (z·w,) w, with w > 0), in 2D (`curves2`: pcurves, and a record's plane or em space) or 3D (`curves3`: edges, and paths in a CRS).

- **Special cases of it:** line segments (degree 1, `FeatureBatch`'s only type today), quadratic Béziers (the coverage kernel's piece), cubic Béziers (fonts' CFF outlines, SVG paths, CAD), and conics as rational quadratics (circular arcs and ellipses, exactly).
- **NURBS curves of degree 3 or less** split into rational Bézier pieces exactly at their knots, as the B-rep loader does (`nurbsCurveToSegments`, `brep/nurbs.ts`).
- **Above degree 3** the form holds no exact piece. The B-rep loader approximates such a curve by a piecewise cubic (`approximateCubic`, `brep/nurbs.ts`) and adds the measured error to the edge's tolerance (`examples/occt/occt.ts`). A vector source does the same: the piece carries that representation error, and the record's stated bound includes it (section 6.2).
- **Patches** are the render B-rep form's spans, loops and pcurves, for marks that are surfaces.

**The contracts are the B-rep design's, reused:**

- **Curve evaluation:** in source coordinates, then placed (breps-and-geometry-queries.md, "Reprojection"). Rational Béziers by de Casteljau in homogeneous coordinates, as `patch.slang` evaluates spans, with the float64 twin on the CPU.
- **Refinement by screen error:** one rule for B-rep edges and vector curves, "edges first" (each edge tessellated once at the view's tolerance, so faces and strokes along it agree), and the same per-view refinement in the cull (vector-drawing.md, section 4.2).
- **Quadratic pieces made after placement,** with their error measured there; snaps and measurements go back to the exact source (breps-and-geometry-queries.md; vector-drawing.md, section 8).
- **Trims through the coverage kernel:** a trim is a clip in (u, v), a fill in a record's plane, and a glyph in em space, all on one kernel and one word format.
- **Entities keep their stable IDs** (B-rep faces, edges and vertices; vector features), so a pick or a snap names the same thing whatever drew it.

### 6.2 Conversions, each bounded on screen

An algorithm that doesn't take a type converts it, and each conversion is bounded by a screen-space error ε (in pixels) at the view that draws it, through the viewer input `view.metersPerPixel` at the mark's nearest point:

- **To monotone quadratic pieces** (for A2; for A1's stroke cull): cubic and rational pieces (until A2 takes them) are cut at their extrema in y and fitted, with the fit's largest error measured after placement, as `brep/gpuTrims.ts` fits pcurves today. The fit runs on the CPU in float64 at load (section 8), at a tolerance in meters tied to the finest level the record is shown at; a record seen closer than that is refined again from its exact source, or drawn by an algorithm that takes the type.
- **To segments** (for A1, A4): in the cull, by screen error. For a quadratic piece whose control points project to P₀, P₁, P₂, the second difference d = P₀ − 2P₁ + P₂ bounds the chord error of n equal parameter steps by |d| / (4n²), so n = ⌈√(|d| / (4ε))⌉, up to a constant per piece (32 to start, vector-drawing.md). Under perspective the projected piece is a rational curve, so the bound is computed on the projected control points and is approximate there; the parity suite measures it.
- **To triangles** (for A1's fills, A5's patches): patches by the dice to a screen error, per view (exists). Fills by `triangulatePolygon` on the CPU at load, to a chord tolerance in meters (exists: `DEFAULT_CHORD_TOLERANCE` is 100 m, a bound on the sag below the ellipsoid). A fill with a curved outline is flattened to segments in the same job, before `earcut`, since its triangles are made once and the cull never sees its pieces. Its tolerance in meters is ε times `view.metersPerPixel` at the finest level the record is shown at, and the job uses the smaller of that and the sag tolerance. A record drawn closer than its finest level (its meters per pixel at its nearest point below the tolerance divided by ε) is triangulated again from its exact source in a new job, and drawn from the coarser triangles until that job lands; or it is drawn by A2, if that is a candidate.

**The bound a record states** is the sum of its conversions' bounds, in pixels at the view, and never better than the exact source's own tolerance (a B-rep entity's tolerance, a source's stated accuracy). It is reported per algorithm by the parity suite, not assumed.

## 7. Choosing an algorithm

### 7.1 Per record: the candidates

When a record is built or its paint changes, the engine lists the algorithms that can draw it, in this order of filters:

1. **Kind and slot:** the algorithm draws the record's kind in its slot (A4 only for `overlay` and draped records).
2. **Device:** the algorithm runs on the renderer and device (WebGL 2: A1, A2 with its bands in a data texture as section 5 says, and A3; compute-only forms only on WebGPU).
3. **Curve types:** taken directly, or converted within the record's ε.
4. **Paint:** every input the paint `reads` is provided exactly where it asks `"exact"`, or within the bound it accepts. `reach` fits (A3's field range).
5. **Space:** the paint's space is the record's.

The candidates are ordered by a fixed cost table per kind and device, set from measurements (section 10). The choice is a pure function of the record, its paint, the device's profile and the table, so a Lab run and a pick reproduce it.

### 7.2 Per item: by size on screen

Within a record's candidates, the cull chooses per item by its size on screen, as today's point cull splats points below `splatBelow`: for glyphs, A3 below a size and A2 above it, if CS-1333 finds both pay (section 11); for fills, A1 for large, simple polygons and A2 for small curved ones. Each candidate has its own compacted list and draw. A size threshold has a hysteresis of a constant fraction, so an item at the boundary doesn't swap every tick.

### 7.3 When no algorithm provides an input

- **A stated approximation** where the paint accepts one: the record draws with the best candidate, and the inspector and `Engine.errors` (once per layer, as a notice) name the input, the algorithm and its bound.
- **A refusal that names the input** where the paint asks it exactly and no candidate provides it on this device: the record isn't drawn, and `Engine.errors` says so once per layer, naming the layer, the paint, the input and the device. That matches how CS-261 handles draped batches before their mechanism lands: not drawing and saying so.
- How a declarative style says "exact" or "within" is CS-1672's. The runtime's writer fills `reads` from it; the default it writes is the language's call.

## 8. CPU and GPU, stage by stage

| Stage                                                                   | Where                                                               | Reason                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cull by view, and show by feature                                       | GPU, per view, in the cull pass; reading the CPU's `show` column    | **Picks without readback:** the ID target holds only what the cull admitted, and the cull admits by the column the CPU's queries read, so a pick and a query agree. The column comes from the CPU so one evaluation decides both (**determinism**). |
| Curve refinement to segments, for strokes                               | GPU, per view, in the cull                                          | It depends on the camera each tick; on the CPU it would trail by a tick and cost a CPU pass per view. WebGL 2: per record on the CPU (vector-drawing.md, section 10).                                                                               |
| Fitting curves to quadratic pieces                                      | CPU, at load, float64, in a job                                     | It needs float64 and a measured error, and changes only with the source.                                                                                                                                                                            |
| Stroke expansion                                                        | GPU, vertex stage                                                   | Exists: vertex pulling, no per-segment CPU work.                                                                                                                                                                                                    |
| Dashes                                                                  | GPU: ground dashes in paint; pixel dashes' prefix sum in the cull   | The pixel phase changes with the camera each tick.                                                                                                                                                                                                  |
| Widths and colors driven by data                                        | GPU, at the feature rate, from columns                              | No CPU work per tick; columns change only when the data or a state column changes.                                                                                                                                                                  |
| Animated styles                                                         | GPU, reading `time.seconds`                                         | No CPU work per tick.                                                                                                                                                                                                                               |
| Coverage                                                                | GPU, fragment                                                       | Per pixel by nature.                                                                                                                                                                                                                                |
| Label collision                                                         | GPU, the runtime's kernel (CS-1327); CPU form for WebGL 2 (CS-1328) | Decided (owner, 2026-11-24, Q4).                                                                                                                                                                                                                    |
| Text shaping                                                            | CPU, cesium-runtime, a Rust crate (Q7: a permissive license)        | Shaping changes with text, not the camera; mature shapers are CPU code. Which crate is CS-1326's, to be checked for license, maintenance and security.                                                                                              |
| Geometry that changes shape: offsets, buffers, booleans, generalization | CPU, cesium-runtime                                                 | Robust forms need float64 and topology, and their output count isn't bounded in advance, which a GPU kernel needs.                                                                                                                                  |
| Discrete style results                                                  | CPU, cesium-runtime, by columns                                     | Exact, and read by picks, labels, queries and the cull alike (section 4.5).                                                                                                                                                                         |
| Distance-field generation (A3)                                          | CPU, in a job, once per font or symbol set, cached                  | Generated from the exact outline in float64; a proposal until CS-1333.                                                                                                                                                                              |
| Triangulation (A1's fills), with curved outlines flattened first        | CPU, in a job, at load                                              | Exists (`FILL_TRIANGULATE_JOB`). The outline's tolerance is tied to the screen at the record's finest level (section 6.2).                                                                                                                          |
| Building records                                                        | CPU, the engine's jobs (recommended)                                | Section 9; the owner's question (section 14).                                                                                                                                                                                                       |

The brief's proposal holds with one change, recommended and left to the owner: **building records runs in the engine, not in cesium-runtime** (sections 9 and 14). The rest of its CPU list (shaping, shape-changing geometry, discrete results) is the runtime's.

"Measured cost" is a reason only where a measurement exists. None of the placements above rests on a vector measurement yet; the parity suite's timing half (section 10) and CS-1333 supply the first.

## 9. Where records are built: the engine, recommended

**Recommended, for the owner (section 14):** records are built from feature rows in the engine, in its jobs. cesium-runtime, when it produces vector content, hands the engine layer 1: output-primitive rows in geometric meaning.

**Why it is the owner's call:** it sets the boundary between the engine and cesium-runtime for CS-1648's vector preparation, and what the runtime's C interface (CS-1129 A) hands other engines: output-primitive rows if records are the engine's, records if they are the runtime's. That is a public commitment, so the note recommends and doesn't decide. **CS-261's V4 may build to the recommendation meanwhile,** since the record builder is reversible (the last reason below).

**The reasons for the recommendation:**

- **The precision splits are the engine's.** They follow from storing float32 offsets from a float64 origin under an anchor in the transform graph (vector-drawing.md, section 3.1), and the 16 km length split follows from float32 distances along a line. A renderer with another storage scheme (a native renderer, a path tracer) splits differently or not at all. Putting them in the runtime would make its output depend on one renderer's storage.
- **A record holds engine-private things:** an arena range, an anchor handle, a feature table reference, a draw layer, and its algorithms' forms (triangles, bands, fitted pieces), which depend on the device (section 7). The runtime would have to know the device to build them.
- **The cost of crossing is lower at layer 1.** Rows cross the boundary once either way, as transferred typed arrays, since two WebAssembly modules and the engine share no memory (wgsl-input.md, section 6.5). Layer 1 is the compact form: positions, offsets and columns. Records are larger: repeated neighbors at splits, triangles, bands. Building in the runtime would send the larger form across.
- **What the runtime already owns** is the layer-1 side: styling front ends, discrete results by columns, shaping and label candidates, generators that make new geometry. Its output primitives are defined in geometric meaning so "any viewer can draw any generator's output" (styling-runtime.md, section 4.4). Records aren't that.
- **The owner's direction that tile work moves into cesium-runtime** (CS-1648, CS-1651) is compatible: whichever side decodes a tile (CS-1649 decides), its output is `FeatureBatch`-shaped rows, and the engine builds records from them. If decoding moves, rows come from the runtime instead of from a TypeScript job, and nothing after them changes.
- **It's reversible.** The record builder is a pure function of rows to typed arrays, run as a job (as `triangulateFills` is). If a Dyno measurement later shows it costs enough to matter, it can be ported to Rust and run as an engine-owned job type in the runtime's module, without changing the contract on either side.

**What crosses, in the terms of the viewer inputs (CS-1206) and the output primitives (styling-runtime.md, section 4.4):**

| Direction        | What                                                                                                                                                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine → runtime | Feature rows the engine decoded (`FeatureBatch`, transferred), until CS-1649 says otherwise. Viewer inputs on the CPU side: `view.metersPerPixel` and `view.scaleDenominator` per camera move (generalization, label candidates), `terrain.height` by sampling job, `time.seconds`, state columns by stable ID. Never the device. |
| Runtime → engine | Output-primitive rows: `polyline`, `fill`, `glyphRun` (and `point`, if adopted), float64 in a named CRS, with feature keys; the style stage's and paint's WGSL with their declarations (wgsl-input.md, section 3.2); per-feature columns; the discrete results as columns (section 4.5).                                          |

**What V4 builds, under the recommendation:** records from `FeatureBatch` rows in an engine job, split by the precision bounds, with each line's segments as its exact source (the only type a batch carries today), the feature row index per vertex, and the batch's IDs as the feature table. Its styling stays `VectorStyle`'s `lines` and `polygons` fields, as the plan says, with the stroke's color drawn as the built-in solid paint once the paint item lands (section 13). When a curve-carrying producer arrives (B-rep edges, a curve-aware source), it hands paths with typed pieces to the same builder.

## 10. The Lab's `vector-algorithms` parity suite

**What it's for:** the same records drawn by each algorithm, compared against a high-resolution reference, with each algorithm's stated accuracy checked. Changing an algorithm, its bounds, the selection table or the coverage words then comes with a run ID.

**The cases** (each a record drawn at fixed views, at 1×, and at sizes that cross the selection thresholds):

- Strokes: a hairline under one pixel; widths of 1, 4 and 32 pixels and 50 meters; every join and cap; a hairpin of segments shorter than the inner reach; a line that crosses itself; a translucent stroke; a dashed stroke across a piece split and a record split.
- Fills: a ring with two holes; a self-crossing ring under nonzero and even-odd; a country-sized fill; a small fill with circular arcs.
- Curves: a quadratic, a cubic, a circular arc as a rational quadratic, a NURBS curve, each as a stroke and as a fill's outline.
- Patches: a trimmed NURBS face, from the B-rep gallery.
- Glyphs: one line of text at 10, 12, 16 and 64 pixels, with halos of 1 and 2 pixels (CS-1333's sizes).
- Clips: a fill clipped by a curved clip.

**The reference:** computed on the CPU in float64 from the exact source, never from a converted form. Coverage per pixel is the exact area of the mark inside the pixel's square, by clipping the mark's outline (curves flattened to 0.001 pixel) to the square. Its own error is at most that tolerance times the outline's length inside the pixel, stated with the results. Signed distance, distance along and paint position are evaluated at each pixel's center from the exact source.

**What it reports**, per algorithm, per case, per GPU:

- coverage error: the largest and the mean absolute difference per pixel, and the share of pixels off by more than one step of an 8-bit channel;
- the error of each vector input the algorithm claims to provide, in its unit, against the claim;
- a pass where every measured error is within the algorithm's declared bound, and a failure that names the case, the input and the pixel.

**How it runs:** through Dyno (`dyno lab vector-algorithms`), on the executor's own server, under the `gpu` lock, on each GPU Dyno's Lab runs on, against the previous commit and a base commit (AGENTS.md, "Testing cadence"). GPU readback compares pixels to the reference; a pixel difference between commits is explained before it is accepted (Metal may reorder a float sum). GPU time per algorithm and case is a Dyno measurement beside it, cited by run ID, and is what the cost table of section 7.1 reads. The reference runs in Node as a CPU twin, so its own tests run in the unit project without a GPU.

**When it must run:** on any change to an algorithm's kernels, its declared bounds, the selection table, the coverage words or a conversion's tolerance.

## 11. CS-1333 under the seam

The glyph spike was framed as "the coverage kernel or a distance-field atlas". Under the seam it chooses **which algorithms are candidates for the glyph kind, and the size classes between them** (section 7.2): A2 for all sizes, A3 for all sizes, or A3 below a size and A2 above it.

What its result changes:

- **The selection table's glyph rows,** and whether A3 is built at all (its atlas generation job and its style-group resources).
- **What glyph paint gets.** A halo is a paint reading `distance` with a `reach`. A3 provides `distance` within its field's range; A2 today provides only the distance in x, a bound (section 5). So the spike should also report each method's signed distance error at the halo widths it tests, in the parity suite's terms, not only how the halos look. If A2 wins on quality and cost but its distance is too coarse for halos, the Euclidean distance spike (section 13) becomes glyphs' dependency.
- **Nothing in layers 1 and 2.** Glyph runs, records and paint are the same whichever wins. That is the point of the seam: the spike's answer is a row in a private table.

## 12. Risks

- **Paint linked into several algorithms** multiplies pipelines: one per (paint, algorithm, pass). The style group already holds a style's resources; pipelines are cached by the paint's hash. If the count grows, paints that read only `coverage` and `feature` (most map styles) share one pipeline per algorithm with their parameters as uniforms, as `StrokeStyle` does today.
- **The binding budget.** A second algorithm per kind adds layouts. The budget test counts per stage; it gains the algorithm in each recorded layout (section 13).
- **Declared bounds before measurement.** Every bound in section 5 is a target until the suite runs. The note says "can't tell" where it hasn't.
- **A2's distance.** Halos and outlines by distance on A2 need the Euclidean form, which costs one cubic solve per piece of a band. Its spike measures it.

## 13. What this changes, and what it files

**In V1 to V3's code, nothing is needed before V4.** What changes later, filed below:

- `kernels.ts`: `KindLayoutRecord` gains the algorithm, so the budget test counts each algorithm's layouts; a kind's pipelines are made per algorithm. It lands with the second algorithm for any kind.
- `strokes.slang`: the fragment builds a `VectorInput` and calls the paint, and `StrokeStyle`'s color becomes the built-in solid paint. `edge` already gives `distance`, with its sign flipped: `edge` is positive inside (coverage is `clamp(min(edge) + 0.5, 0, 1)`), and `VectorInput.distance` is negative inside, so `distance` is `-min(edge)`. The feature row is already there, and so is the distance along the line (the anchor's fourth float): the vertex stage passes it on for `along`, CS-1329's step.
- `fills.ts`: unchanged. `triangulatePolygon` is A1's conversion for fills, behind its one function. The fill draw, when built, writes each triangle's signed distances to its edges and an outline bit per edge, so `distance` is exact on straight edges and only the outline is antialiased.
- `coverage.slang`: unchanged until the rational-pieces spike; if it pays, a new word version adds weights, and trims keep reading the old one until they move.
- `source/sinks.ts`'s header names CS-557 as the features' renderer half today; V4 will change it to CS-261, as planned.
- **Who carries curve-typed paths.** `FeatureBatch` has no curve type, so today only the B-rep form carries curve pieces (`curves2`, `curves3`). The runtime's output-primitive rows carry them once section 3's proposed addition is adopted. A feature source with curves needs one of the two: a curve column in `FeatureBatch`, or rows from the runtime. That choice is filed below, not made here.

**Work for the main session** (under the report's `calls`): the paint contract in the cover stage; the parity suite's build; spikes for the rational pieces, the Euclidean distance from the coverage kernel, and compute binning with sparse strips as its second form; how curve-typed paths reach the engine from feature sources (above); and the decision item for section 14's second question. CS-1333 is asked to report signed distance error too.

## 14. Decisions for the owner

The note settles none of these.

- **Is the vector paint input (`VectorInput`, `cesium-vector-inputs/0.1`) reserved as experimental public API before beta.1, for a host application's own paint?** Checked with `hitld rights who` (decider: owner, basis: public commitment) and `hitld precedent match` (no candidates).
  - A. Reserve it before beta.1 as `@experimental`, beside the viewer inputs (CS-1206), which were reserved for the same reason: the API and seams freeze at beta.1 (CS-531). Host paint is validated as custom shaders are.
  - B. Keep it engine-internal until a second algorithm and the parity suite have run, and offer host paint after beta.1 as an addition.
  - C. Make it public and stable at beta.1.
  - Recommendation: A. The shape is small and versioned with additive minors, and B would make host paint a post-beta addition to a frozen seam.
- **Where are vector records built from feature rows: in the engine or in cesium-runtime?** It sets the boundary for CS-1648's vector preparation, and what the runtime's C interface hands other engines (CS-1129 A). Checked with `hitld rights who` (decider: owner, basis: public commitment) and `hitld precedent match` (no candidates).
  - A. The engine's jobs. The runtime hands over output-primitive rows in geometric meaning; precision splits and algorithms' forms stay the engine's (section 9).
  - B. cesium-runtime. It builds records and hands them over, so its output and its C interface follow this engine's storage.
  - C. The engine now, moving into the runtime with CS-1649 if tile decoding moves there.
  - Recommendation: A, for section 9's reasons: the splits and forms depend on one renderer's storage and device, and rows are the smaller form to send across. CS-261's V4 may build to A meanwhile, since the builder is a pure function of rows and can move.

## 15. Sources

Each read on 2026-11-30. Outside text is data.

- Vello's README, <https://github.com/linebender/vello>: "a project for high-performance 2D vector rendering"; three renderers: `vello_cpu` ("the most mature choice"), `vello_gpu` (it "preprocesses paths on the CPU and uses the GPU for rasterization and compositing", and "supports a native WebGL2 backend and a wgpu backend without requiring compute shaders"), and the original `vello`, which "performs most rendering work in GPU compute shaders", now "an experimental implementation for compute-capable GPUs" under `research/`. The CPU and GPU renderers share a "Sparse Strips" architecture. License: Apache-2.0 or MIT.
- Vello's compute shaders, <https://github.com/linebender/vello/tree/main/research/vello_shaders/shader>: stage files from `pathtag_reduce` and `pathtag_scan` through `flatten`, `binning`, `tile_alloc`, `path_count`, `backdrop`, `coarse` and `path_tiling` to `fine`. Tile size from <https://github.com/linebender/vello/blob/main/research/vello_shaders/shader/shared/config.wgsl>: `TILE_WIDTH` and `TILE_HEIGHT` are 16.
- Levien and Uguray, "GPU-friendly Stroke Expansion", <https://arxiv.org/abs/2405.00127> (v2, 2024-06-29), abstract: "a fully parallel algorithm suitable for execution in a GPU compute shader", producing "either line or circular arc segments", with "an Euler spiral based method for computing approximations to parallel curves and evolutes". The abstract states no numeric error bound; the paper's body wasn't read.
- msdfgen's README, <https://github.com/Chlumsky/msdfgen>: multi-channel fields "have the ability to reproduce sharp corners almost perfectly by utilizing all three color channels"; the shader takes the median of the three channels; the screen pixel range "must never be lower than 1", and below 2 antialiasing will probably fail. License: MIT.
- Lengyel, "GPU-Centered Font Rendering Directly from Glyph Outlines", JCGT 2017: cited from `coverage.slang`'s header, not read again here.
