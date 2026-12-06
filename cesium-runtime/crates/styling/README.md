# cesium-styling: the styling pipeline's stage catalog

This is the stage catalog of the styling pipeline (CS-1907, build item 1 of `docs/design/styling-pipeline.md` in Cesium 2.0's repository). It defines each stage once: its meaning, its data layouts, its CPU form and its reference vectors. The CPU forms in this crate are the reference every GPU executor is checked against (CS-1911's interpreter, the stage kernels, 2.0's binding in CS-1912), and they are the CPU path's fallback for WebGL 2 and for hosts that don't share a device (the design's section 5).

cesium-runtime is pre-release (CS-1648): every layout here is at version 0.1, and any of it may change before the owner stabilizes a release. A change still follows the version rule in section 7, so a viewer can tell.

`collide` is CS-1328's, and isn't here. `emit` reads collision's result in the form section 1.7 gives.

## 1. The stages

The set is closed: content names stages and sets their parameters as data, and can't add one. Each stage is written as a GPU kernel will be: a dispatch over elements, items or cells, and a function per invocation. The code between `// invocation: begin` and `// invocation: end` in `src/stages/` is what a kernel mirrors, and every loop in it is `for` over `0..` an integer literal or a constant this crate declares, with an early `break` (AGENTS.md's GPU safety rules). A test reads every file in that folder and fails, naming the line, on any other loop there: `while`, `loop`, a label, a `for` over anything else, or an iterator adapter.

The order of every output is fixed by element index, through prefix sums, never by the order an atomic happens to give. So a GPU kernel writes the same records in the same slots as the CPU form, and the reference vectors compare record by record.

### 1.1 The order in a tick

```text
set's positions --warp (content under a curvilinear node only)--> positions as drawn
positions as drawn --generate--> items           --+
positions as drawn --aggregate--> cluster items  --+--collide (CS-1328)--> emit --> billboards and decals
set's columns + tick inputs --evaluate--> attribute columns ----------------------^   and the viewer's draws
terrain samples (from the items, the terrain and its epoch) ---------------------------^
```

A stage re-runs only when an input it reads changes (the design's section 3.4): a style that reads only the content's properties runs `evaluate` once per set, on arrival.

### 1.2 What the stages read besides a set's columns

- **A set's tangent frame** (`inputs::SetFrame`): east, north and up at the set's origin, unit vectors in the set's axes, fixed when the session makes the set. `generate` measures headings in it, `aggregate` bins ground cells in it, and `emit` places offsets and terrain in it. Over a set that spans an angle θ of arc at the body's center, it differs from the local frame at an element by up to about θ.
- **A view** (`inputs::View`), for `aggregate`'s screen cells: the view-projection relative to the view's render origin (column-major, to WebGPU's clip space with depth 0 to 1), the set's origin minus the view's render origin in meters (reduced in binary64 on the CPU, `float32` on the GPU), and the viewport in pixels. Pixels count from the viewport's top left corner.
- **Positions** are `float32` meters relative to their set's origin, on both sides. The CPU forms widen them to binary64 and compute there.
- **Tick inputs** are the style tree's uniform inputs. A tick input that CS-1206 declares as `camera.viewportSize` is the tree's uniform `camera_viewportSize`, since the tree's names have no dots.
- **The terrain epoch** is a new tick input, a `uint32` that counts terrain tile changes, so `emit` re-runs when new terrain samples arrive (section 4), and it re-runs when the items change too. CS-1912 adds it to CS-1206's declarations with the design's other new inputs.
- **Bounds:** a set gives a stage at most `MAX_ELEMENTS` (2²⁴) elements, as a decoded tile has at most 2²⁴ features, so an element's index always fits a `uint32` below `NO_ELEMENT` and a count of elements is exact in `float32`. Every position is finite. A stage refuses either by name.

### 1.3 `evaluate`

- **Meaning:** runs a compiled style over a set's elements (features, points, vertices, items) and writes one attribute column per output the style names.
- **Reads:** the set's columns (the content's properties and the per-feature state, CS-1108), and the tick inputs.
- **Writes:** attribute columns in the formats of section 2, in the order of `formats::ATTRIBUTES`. An output's name is its attribute's, and its type is fixed: `show` a bool, `color` a float4 with no unit, `opacity` a float with no unit, `size` a float in `px`, `mm` or `m`, `offset` a float3 in `m`, `ramp` a float in any unit. Any other output, or another type, is refused by name.
- **CPU form:** the style tree's column evaluator in binary64 (`stages::evaluate`), then each value rounded into its format (`formats`). A missing value takes its attribute's default (section 2).
- **GPU form:** CS-1908's program on CS-1911's interpreter, in float32, rounding the same way. Its bounds are the interpreter's: `MAX_OPS` per element per size class, and elements per dispatch × ops ≤ `MAX_DISPATCH_WORK`.

### 1.4 The warp step

- **Meaning:** for content under a curvilinear node, a route's warp maps a set's positions before `generate`, `aggregate`, `collide` and `emit` read them, so a label sits on its feature as the viewer draws it, and clusters bin in the cells the viewer shows (CS-1935's note; `docs/design/application-curvilinear-functions.md`, section 10.2).
- **Data layout:** a warp is a style tree with one feature-rate input, `position` (a float3 in `m`, never missing), uniform inputs for the route's parameters, and one output, `position` (the same type). Positions in and out are `float32`, relative to the set's origin, in the set's axes, as `generate` reads them: the center is the set's origin. A warp that needs another point (the route's anchor, say) takes it as a uniform input in the same frame, relative to the set's origin, which the CPU reduces in binary64.
- **CPU form:** the tree's evaluator in binary64, rounded to `float32` (`stages::warp`). It refuses a position in or out that isn't finite.
- **GPU form:** the interpreter, in `float32`, within section 6's tolerance per op.
- Whether a route's warps lower to the tree is CS-1935's decision 13.1. This step is where one runs, whichever way that is answered.

### 1.5 `generate`

- **Meaning:** makes items from elements: a symbol at each point (`AtPoint`), items every `spacing` meters along a line from `start` meters through its end (`AlongLine`), or one item halfway along a line by length (`LineMiddle`, a label's anchor). Cluster anchors are `aggregate`'s.
- **Reads:** points (a position and a feature row each) or lines (positions, a start per line, and a feature row each), the generator and its parameters, the set's tangent frame.
- **Writes:** a shape buffer of billboard or decal items (section 3). An item is a record with its anchor, set, feature row and heading written, and every other field zero. The heading is the segment's, in radians clockwise from north in the set's tangent frame, in (−π, π]: a segment due south has heading π, never −π, and a vertical one, with no east or north component, has heading 0 (a kernel tests for it and never calls `atan2(0, 0)`, which WGSL leaves undefined). An item at a point has heading 0.
- **Bounds:** at most `MAX_ITEMS_PER_ELEMENT` (64) items per element, the rest counted in `dropped`. A line of more than `MAX_LINE_VERTICES` (1,024) vertices is refused by name; the session splits such lines (below).
- **Passes:** pass 1 (`count_items`): each element counts its items, the ones it writes and the ones beyond the cap. Passes 2 and 3 (`write_items`, from pass 1's counts): an exclusive prefix sum gives each element's first slot; each element writes its items there, and what lands past the capacity is counted in `dropped`, with every element's items beyond the cap. Items are in element order, then in order along the line. Each line's items are written in one walk along it, with the heading's `atan2` once per segment an item lies on. A segment of zero length is stepped over. An item exactly on a vertex lies on the segment before it and takes that segment's heading; an item at 0 m lies on the first segment of nonzero length. When pass 3 is given more items than the line holds (a kernel's passes can sum a line's length differently, since a compiler may reorder a float sum), the items past the end sit at the line's end with its last nonzero segment's heading.
- **Split lines:** a splitter has to give each piece two numbers from the whole line: its start offset, the distance along the whole line where the piece begins, so `AlongLine` keeps its phase (a piece's first item at the first `start + k × spacing` at or after its offset); and the whole line's length, so `LineMiddle` makes its one item on the piece that holds the middle. The item that builds the splitter adds both to the line set's layout; until then a longer line is refused.

### 1.6 `aggregate`

- **Meaning:** bins a set's points into screen or ground cells, then makes one shape per occupied cell: clusters, and the cell counts as a density grid.
- **Reads:** points, a binning (square screen cells of a size in pixels over a view, or square ground cells of a size in meters, a number of columns and rows from an east and north origin in the set's tangent frame), the set's tangent frame.
- **Writes:** the counts per cell, row by row from the first; each cell's representative, its lowest element index (`NO_ELEMENT` when empty); the elements in no cell; a shape buffer of one billboard item per occupied cell in cell order, anchored at its representative, with the representative's feature row; and the shape counts.
- **The shape counts** are a `uint32` column by shape slot, `shapes.capacity` entries (zero past `count`): entry i is the count of the cell whose item is in slot i. They reach a label as a column of the cluster items, not of the set: a cluster style runs `evaluate` over the items, so its element i is slot i, and reads the count as the feature-rate column `cluster_count` (exact in `float32`, since a cell holds at most 2²⁴ elements); `emit` then reads that style's columns by slot, not by feature row. Reading by slot, and a count's text as a glyph run (CS-1326), come with the item that draws cluster labels (section 8).
- **Bounds:** at most `MAX_CELLS` (65,536) cells. A screen element on the viewport's far edge belongs to the last cell; one behind the eye or outside the clip volume is in no cell. A ground cell holds its west and south edges, so the grid's east and north edges are outside it, with everything beyond them.
- **Passes:** each element adds one to its cell's count (an atomic add) and offers its index as the representative (an atomic minimum, so the lowest index wins on every executor); then an exclusive prefix sum over the occupied cells places the items. A GPU has no atomic on floats, so a cluster is anchored at an element, not at a mean.
- Per set: a cluster never spans two sets. Clusters across a tile's edge are a later minor version's.

### 1.7 `emit`

- **Meaning:** completes the drawable records: orientation, size in its unit, color, opacity and whether each is visible.
- **Reads:** the items `generate` or `aggregate` made; the attribute columns `evaluate` wrote, by each item's feature row (a row past the columns reads their last row, as a kernel's clamped read does); collision's result per item, or none (all shown, opaque); the terrain samples made from these items, one per item slot, or none (on the CPU, another count of samples is refused by name: they were made from other items; on a GPU, a slot at or past the column's count reads as an invalid sample, flat); the style (below); the set's tangent frame.
- **Collision's result,** as `emit` reads it: one `uint32` per item, bit 0 set when shown, bits 8–15 the chosen candidate, bits 16–23 the fade's opacity (`unorm8`). CS-1328 specifies collision and may add to the word as a minor version.
- **Writes:** one record per item, in the item's slot, with the items' capacity, count and `dropped`. An item that isn't shown, or that collision hides, keeps its record with `visible` clear, so slots stay aligned with collision's candidates and the viewer's cull compacts the rest.
- **Placement:** an item clamped to terrain moves along the set's up by its sample's height delta when the sample is valid; then the `offset` attribute moves it east, north and up in the set's tangent frame.
- **Opacity** is the `opacity` attribute times collision's fade, rounded to `unorm8`. **Visible** is `show` and collision's shown.
- **A billboard's style:** its orientation mode and angles, a pivot, a picture (an image, or a glyph run from CS-1326) and a height reference. Its angles by mode: `screen`, the style's rotation; `upright`, none; `ground`, the item's heading plus the style's, then the terrain's slopes toward east and north; `fixed`, the item's heading plus the style's, then the style's pitch and roll.
- **A decal's style:** half extents, a heading added to the item's, a pattern or the `color` attribute as its fill, an order and a height reference.

## 2. The attribute formats

Version kind `cesium-runtime:attributes`, version 0.1. One value per element, in a fixed format per attribute, little-endian and padded to whole 32-bit words, so a kernel reads and writes a column as `array<u32>`. Meshes, point clouds, splats, vectors and B-rep faces read them by element index in their own draws.

| Attribute | Format                                                                                             | Bytes per element | When missing                                                |
| --------- | -------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------- |
| `show`    | one bit: bit i mod 32 of word ⌊i / 32⌋                                                             | 1/8               | shown                                                       |
| `color`   | `rgba8unorm`, linear-light, straight alpha (byte 0 red)                                            | 4                 | opaque white                                                |
| `opacity` | `unorm8`                                                                                           | 1                 | 1                                                           |
| `size`    | `float16`, in the column's unit: `px`, `mm` (on paper, at the view's scale) or `m` (on the ground) | 2                 | "no value", the bits `0x7e00`: the viewer's default size    |
| `offset`  | three `float16` in meters, east, north and up in the set's tangent frame, then a zero              | 8                 | zero                                                        |
| `ramp`    | `float32`, saturating to ±3.4028235 × 10³⁸                                                         | 4                 | "no value", the bits `0x7fc00000`: the ramp's no-data color |

- **`unorm8`** is ⌊0.5 + 255 × min(1, max(0, x))⌋, as WGSL's `pack4x8unorm` rounds each lane.
- **`float16`** is rounded to nearest with ties to even, from binary64 in one step. A finite value past ±65,504, or an infinity, saturates to ±65,504. A size below zero is zero.
- **"No value"** is compared as bits, never as a value: a GPU may assume no NaN, so a reader loads the word as a `u32` and compares it before it reads the word as a float, and no NaN reaches a float operation. A size, offset or ramp that is a NaN on the CPU is missing.
- **A NaN lane of a color or an opacity** is written 0, as the CPU form's `unorm8` does. It isn't the missing value (a missing color is opaque white). A GPU's float rules leave that lane undefined, so no vector holds one.
- **The size's unit** is the column's: the style tree's unit on the `size` output. Tags: 0 pixels, 1 paper millimeters, 2 ground meters.

## 3. The shape records

Billboards and decals live in a **shape buffer**: a header of four `uint32` words (`count`, `dropped`, `capacity`, `stride` in words), then `capacity` records of `stride` words. `count` ≤ `capacity` records are written, in order; `dropped` counts the shapes that didn't fit (CS-1138). A kernel that appends with an atomic clamps `count` to `capacity` before the viewer reads it. A reader takes the stride from the header, never from its own version, so a reader built for 0.1 reads the words it knows of each record of a later 0.n. A buffer is at most 128 MiB, header included (`MAX_SHAPE_BUFFER_BYTES`): a stage binds the whole buffer as one storage binding, and WebGPU's default `maxStorageBufferBindingSize` is 128 MiB, below the default `maxBufferSize` of 256 MiB. A stage refuses a larger capacity by name.

### 3.1 The billboard record

Version kind `cesium-runtime:billboard`, version 0.1: 13 words.

| Word | Field                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| 0–2  | anchor x, y, z: `float32`, meters, relative to its set's origin, in the set's axes                                             |
| 3    | set: `uint32`                                                                                                                  |
| 4    | feature row: `uint32`                                                                                                          |
| 5    | bits 0–15 size (`float16`, `0x7e00` for the viewer's default); bits 16–23 the size's unit tag; bits 24–31 the orientation mode |
| 6–8  | angles 0, 1 and 2: `float32`, by the mode                                                                                      |
| 9    | pivot: bits 0–15 x, bits 16–31 y, each `unorm16` over the picture's box from its left and bottom edges                         |
| 10   | color: `rgba8unorm`, linear-light, straight alpha (byte 0 red)                                                                 |
| 11   | picture: bit 31 set for a glyph run, clear for an image; bits 0–30 its index                                                   |
| 12   | bits 0–7 opacity (`unorm8`); bit 8 visible; bits 9–15 zero; bits 16–23 collision's chosen candidate; bits 24–31 zero           |

| Mode                                                                                                                | Code | Angle 0                                                | Angle 1                               | Angle 2            |
| ------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------ | ------------------------------------- | ------------------ |
| `screen`: faces the camera; up is the screen's up                                                                   | 0    | rotation in the screen plane, radians counterclockwise | 0                                     | 0                  |
| `upright`: faces the camera, turning only about the set's up                                                        | 1    | 0                                                      | 0                                     | 0                  |
| `ground`: lies on the surface; its normal is (−slope east, −slope north, 1), normalized, in the set's tangent frame | 2    | heading, radians clockwise from north                  | the terrain's slope toward east (m/m) | toward north (m/m) |
| `fixed`: heading, pitch and roll in the set's tangent frame                                                         | 3    | heading                                                | pitch                                 | roll               |

A reader that meets a mode it doesn't know, a later minor version's, draws it as `screen` and counts it. A size unit tag it doesn't know is refused by name.

### 3.2 The decal record

Version kind `cesium-runtime:decal`, version 0.1: 11 words. The viewer drapes it with its own surface projection (`docs/design/surface-projection.md` in Cesium 2.0).

| Word | Field                                                                                                                                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–2  | center x, y, z: `float32`, meters, relative to its set's origin                                                                                          |
| 3    | set: `uint32`                                                                                                                                            |
| 4    | feature row: `uint32`                                                                                                                                    |
| 5–7  | half extents along the heading, across it and along up: `float32`, meters                                                                                |
| 8    | heading: `float32`, radians clockwise from north in the set's tangent frame                                                                              |
| 9    | fill: `rgba8unorm` (byte 0 red), or a pattern's index                                                                                                    |
| 10   | bits 0–7 opacity (`unorm8`); bit 8 visible; bit 9 set when the fill is a pattern; bits 10–15 zero; bits 16–31 order (`uint16`, drawn in ascending order) |

## 4. The per-tick terrain input

Version kind `cesium-runtime:terrain-sample`, version 0.1: a column of one sample per item slot, which `emit` reads. The column is a header of two `uint32` words (`count`, `stride` in words), then `count` samples of `stride` words. A reader takes the stride from the header, so a reader built for 0.1 reads the words it knows of each sample of a later 0.n. A sample at 0.1 is four words:

| Word | Field                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------- |
| 0    | height delta: `float32`, meters along the set's up, from the item's anchor to the terrain under it |
| 1    | slope toward east: `float32`, meters per meter                                                     |
| 2    | slope toward north: `float32`, meters per meter                                                    |
| 3    | bit 0 set when the sample is valid (terrain is resident under the item); bits 1–31 zero            |

An invalid sample's other words are zero, and `emit` leaves its item where it is, flat.

- **Keyed by item slot, made from the items:** sample i is the terrain under the anchor of the item in slot i (`terrain::sample_items`), and the column has one sample per item. Its maker reads the items and the terrain, so it re-runs whenever either changes: each time `generate` or `aggregate` writes new items, and each time terrain tiles change (the terrain epoch counts those), and `emit` re-runs after it. Samples aren't keyed by source element, because an element's items sit at different places (up to 64 along a line), and `aggregate`'s representatives change with the view, while a height delta is measured from one item's anchor. Re-making them costs one bilinear lookup per item. A column of the right count made from older items is not detected, since the count alone can't tell: the binding's dependency tracking is the guard, as the maker depends on the items, so a new draw of items always re-makes the column before `emit` reads it.
- **Who makes them:** a CPU job or a sampling kernel over the host's borrowed height textures (the design's section 4.5). Which of those samples real terrain is a later item.
- **The reference for one source** is `terrain::HeightGrid`: a regular grid of heights in the set's tangent frame (2 to 4,096 samples along each axis), sampled bilinearly, with the bilinear patch's slopes. A sample on the grid's edges is valid, and one outside it, or at an anchor that isn't finite, isn't. The tangent plane departs from a curved body, over a distance d from the set's origin, by about d² / 2R (on WGS84, 7.8 cm at 1 km and 7.8 m at 10 km). A grid in this form is already in the set's frame, so whatever makes it from real terrain owns that difference.

## 5. The ramp table

Version kind `cesium-runtime:ramp`, version 0.1. The one stage function a viewer runs per fragment (the design's section 10.4 (a)): `evaluate` writes a per-vertex `ramp` word, the viewer interpolates it across a triangle as two values (below) and samples this table at each fragment. Nearest filtering gives bands; isolines are a generator's shapes, not the ramp's.

| Word           | Field                                                                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0              | the header's length H in words: 5 at version 0.1                                                                                                                                                      |
| 1              | the domain's low end: `float32`                                                                                                                                                                       |
| 2              | the domain's high end: `float32`, above the low end                                                                                                                                                   |
| 3              | bits 0–15 the entry count N (2 to 256); bit 16 set for linear filtering, clear for nearest; bit 17 set when a value outside the domain gives the no-data color, clear when it clamps; bits 18–31 zero |
| 4              | the no-data color: `rgba8unorm`                                                                                                                                                                       |
| H to H + N − 1 | the entries: `rgba8unorm`, linear-light, straight alpha (byte 0 red)                                                                                                                                  |

A reader takes H from word 0, so a reader built for 0.1 finds the entries of a later 0.n, whose header may be longer.

**Sampling,** per lane, with the entries as numbers in [0, 1]:

1. Per vertex (or point), the viewer loads the `ramp` word as a `u32`. Its validity v is 0 when the word is the "no value" bits, `0x7fc00000`, and 1 otherwise; its value s is the word read as a `float32` when v is 1, and 0 when v is 0. It passes two varyings to the rasterizer, v and v × s, and both interpolate across the triangle like any varying (`ramp::RampVarying`). Neither is ever a NaN. Per fragment, an interpolated v below ½ gives the no-data color; otherwise the value is (v × s) / v, interpolated over the present vertices only. So a triangle with a missing vertex shows no data over the part nearer that vertex, and the present vertices' values over the rest; a point's v is 0 or 1 exactly.
2. t = (value − low) / (high − low). Outside [0, 1], clamping clamps t; otherwise the value gives the no-data color.
3. Nearest: entry min(⌊t N⌋, N − 1).
4. Linear: x = t (N − 1), i = min(⌊x⌋, N − 2); entries i and i + 1 mixed by x − i, in linear light.

A viewer may hold the entries as an N × 1 `rgba8unorm` texture with clamp-to-edge addressing and filter in hardware, if it stays within section 6's tolerance: nearest at u = t, and linear at u = (t (N − 1) + ½) / N, so that t = 0 and t = 1 land on the first and last texels' centers (`RampTable::texture_u`).

**From color stops** (`RampTable::from_stops`, a MapLibre `interpolate` with `linear`): the domain runs from the first stop to the last, colors run linearly between stops, and entry k is the color at k / (N − 1) along the domain for a linear table, or at the middle of band k, (k + ½) / N along, for a nearest one.

## 6. The reference vectors

`vectors/stages.json` holds fixed inputs for every stage, the formats, the terrain sample and the ramp table, with this crate's answers. `tests/stage_vectors.rs` writes it (`CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-styling`) and otherwise fails, naming the first stale line, when the file isn't what the build writes. `src/vectors.rs` builds the cases, so a Rust consumer can build the same inputs. A style's tree is private (CS-1458 A), so the record carries its listing for people; a consumer outside the runtime takes the programs the session compiles from it.

Positions, matrices, grids, spacings and the stage cases' inputs are values `float32` holds exactly. Every stage case keeps its elements at least a thousandth of a cell, band or spacing away from an edge, or exactly on one where `float32` computes the position exactly, keeps its values off rounding ties, and keeps headings off atan2's branch cut except one due south, so `float32` and binary64 make the same discrete choices. `generate`'s cases record pass 1's counts per element, and one case gives passes 2 and 3 a count past what its line holds, as another executor's pass 1 can. The format cases test rounding itself, so they hold ties and values `float32` doesn't hold exactly, and each case's name says which. Agreement at these vectors is a sample, not a property.

**Tolerances** for an executor against the record (also in the file):

| What                                                                                                                                                                                     | Tolerance                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Counts, `dropped`, pass 1's counts, capacities, strides, set ids, feature rows, show and visible bits, units, modes, pictures, fill kinds, orders, candidates, cells and representatives | exact                                                                                                                                                                          |
| `unorm8` values: color, opacity, ramp entries                                                                                                                                            | 1 unit per lane                                                                                                                                                                |
| `float16` values: size, offset                                                                                                                                                           | 1 unit in the last place                                                                                                                                                       |
| `float32` positions: anchors and centers                                                                                                                                                 | 10⁻⁶ × (1 + the case's largest coordinate) meters per lane; in the pipeline case, plus the warp's tolerance                                                                    |
| `float32` warped positions                                                                                                                                                               | 10⁻³⁷ + 3 × 10⁻⁷ × (1 + the case's largest coordinate in or out) meters per lane, per op the warp's program runs                                                               |
| `float32` headings                                                                                                                                                                       | compared around the circle (π and −π are one heading): 4,096 units in the last place of `float32` at the CPU's heading, plus 10⁻⁶ radians; at most about 10⁻³ radians, near ±π |
| Terrain height deltas and slopes                                                                                                                                                         | 10⁻⁶ × (1 + the grid's largest height) meters, and 10⁻⁶ × (1 + the slope)                                                                                                      |
| Ramp samples                                                                                                                                                                             | 1/255 + 10⁻⁶ per lane; a fragment whose interpolated validity is within 10⁻⁶ of ½ may give the no-data color or a value's (no vector has one there)                            |
| A `float32` `ramp` attribute                                                                                                                                                             | 10⁻³⁷ + 3 × 10⁻⁷ × the CPU's value per op the program runs, as the style tree's readback tolerances state an op's                                                              |

- **Headings** take WGSL's bound on `atan2` for `float32`, 4,096 units in the last place (for |x| from 2⁻¹²⁶ to 2¹²⁶, with y finite and normal), rather than a polynomial the kernels must share: it is about 10⁻³ radians (0.06°) at most, which no drawn label shows, and the 10⁻⁶ radians cover the segment's direction rounded to `float32`. That bound says nothing on the axes, so the axes are the kernel's rule, exact: east 0 and north 0 gives 0; east 0 gives 0 for north above 0 and π for north below 0; north 0 gives π/2 or −π/2 by the sign of east; otherwise `atan2(east, north)` within the tolerance above.
- **Near-vertical segments:** where a segment's horizontal length is under 10⁻³ of its length |d|, the direction's rounding to `float32` moves the heading by more than the tolerance, so any heading conforms, as near a vertex.
- **Near a vertex,** an item within the position tolerance of a vertex may lie on either segment on an executor, so either segment's heading conforms.

These are agreement between executors, which says nothing of a style's precision or accuracy.

## 7. Versions

Each layout carries its own `major.minor` (CS-1779), answered by the C interface's `cr_version_of` and checked by `cr_require` with `CR_VERSIONED_LAYOUT` and the layout's name (`CR_ATTRIBUTES_LAYOUT`, `CR_BILLBOARD_LAYOUT`, `CR_DECAL_LAYOUT`, `CR_RAMP_LAYOUT`, `CR_TERRAIN_SAMPLE_LAYOUT`), and listed in `version::LAYOUTS`. A minor version only adds, and each layout says where an addition goes, so a viewer built for `0.m` reads every `0.n`:

- **Billboards, decals and terrain samples:** a field after the last, which the stride in the buffer's or column's header skips.
- **The ramp table:** a header field after the last, which the header's length in word 0 skips; the entries start where the header ends.
- **Attribute columns** are dense, with no header, so a kernel or a draw can read one as a typed array: an attribute's per-element format is fixed for its major version. A minor version adds an attribute (a new column, with a new code) or a size unit tag, and a change to an attribute's format is a major version.
- **Anywhere:** a flag bit that was zero, an orientation mode, a generator.

Another major version is refused by name. The C interface went to 0.2 with this kind.

## 8. Not here yet

- **Job types.** The CPU forms run as functions in this crate's tests; the session's job types for them, and the WebAssembly module's and C interface's payloads, come with the CPU path's binding (CS-1912). Today's module and C library don't call them.
- **`collide`** (CS-1328), the program format and its validator (CS-1908), the interpreter (CS-1911), the stage kernels and the executor (CS-1910).
- **A sampler of real terrain** into the form of section 4.
- **The line splitter's offsets:** each piece's start offset along the whole line and the whole line's length (section 1.5), with the item that builds the splitter.
- **Cluster labels:** `emit` reading a cluster style's columns by slot, and a count's text as a glyph run (section 1.6), with the item that draws cluster labels.
