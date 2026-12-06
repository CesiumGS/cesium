# cesium-tiler: the client tiler

The client tiler (CS-1796; `docs/design/outside-sources-in-cesium-runtime.md`, section 7, in Cesium 2.0's repository). It gives an untiled source (a GeoJSON file, a KML document, a GeoParquet file's row groups) a tile tree, and cuts a tiled source's last level into deeper tiles on demand. It works on features in plain columns in a scheme's plane, does no I/O, and holds nothing between jobs: what a tile below needs comes back from the host as a slice.

## The tree

Two quadtrees, as 2.0's `TilingScheme` has them (`packages/core/src/globe/TilingScheme.ts`):

- **Geographic** (`WorldCRS84Quad`): two tiles at level 0, rows from the north. The plane is longitude and latitude in degrees, so EPSG:4979 positions go in as they are. The tree has an explicit root, the world, whose two children are the level-0 tiles; below them each tile is a quarter of its parent's region in longitude and latitude, which is 3D Tiles' implicit tiling's rule, so each level-0 tile is the root of an implicit quadtree.
- **Web Mercator** (`WebMercatorQuad`): one tile at level 0. The plane is Web Mercator over the world's width, 0 to 1. Its tiles halve Web Mercator's y, not latitude, so every tile is explicit: its region comes from its own key.

Tile edges are whole multiples of the tile's size, which binary64 holds exactly, so neighbors share their edges bit for bit. A tile's region in radians is converted from its box in the plane, so it is that box to the conversion's rounding: a host matches tiles by key, never by comparing regions. Past `MAX_LEVEL` (30) there are no tiles: `Scheme::columns`, `rows`, `tile_size`, `bounds` and `region` return `None` there, and `TileKey::children` returns `None` at `MAX_LEVEL`.

## The jobs

- **`Index::build`** reads a whole untiled source once and cuts it to the tiles of a coarse level: the first level at which no tile's slice is past `index_slice_bytes` (8 MiB by default). The levels above it read one generalized slice: the source with what the coarse level's parent tolerance drops left out. The host holds the index. Its tiles are in Z order, so whether anything lies below a tile above the coarse level is a binary search; such a tile's content still reads every feature of the generalized slice, so its work grows with the source, not the tile.
- **The coarse level is the same across the whole source.** A source with one dense place divides everywhere to that place's level, and a polygon that covers the world puts a slice in every tile there: 2 × 4^level of them on the geographic tree. A coarse level that adapts to where the source is dense is CS-1683's.
- **`tile`** cuts one tile from a slice that holds it (its parent's, the index's at the coarse level, or a whole source): its content, its geometric error, whether it is a leaf, and its own slice for its children. A tile is a leaf at `max_level` (20) or when its slice holds `leaf_positions` (4,096) or fewer; a leaf's content is exact.
- **`overzoom`** cuts a tile below a tiled source's last level from its ancestor's content at that level: clipped to its box, nothing simplified, no new detail, its geometric error halving per level and 0 at `max_overzoom` levels below. Overzoom adds no precision: an MVT tile's integer coordinates stay what they were.

## Clipping, simplification and small features

Sizes are in tile units, a tile being `extent` (4,096) across at every level, as an MVT tile is.

- **Clipping with a buffer:** a tile's content reaches `buffer` (64) units past its edge, for the viewer to clip at the tile's edge, as Cesium's vector drafts' `clip` has it. A segment is clipped against the four edges at once, and each crossing is computed from the segment's end with the smaller coordinate, so the same segment crosses the same edge at the same bits in every tile. A ring is clipped by the angle its outside stretches turn around the box (`src/clip.rs`): it follows the box's edge through the corners as far as the ring turned.
- **Simplification per level:** Douglas and Peucker's, by an importance computed once over each whole line and ring, capped down the recursion, so keeping the positions above a tolerance is exactly Douglas and Peucker's at that tolerance (`tolerance`, 3 units). A line's ends, and a ring's first position and its first two splits, are always kept, so a kept ring has three distinct positions. A simplified ring can cross itself, and a hole its outer ring ("What a tile's rings can be", below).
- **Small features:** at a level, a line shorter than the tolerance, or a ring whose area is under its square, is dropped, measured over the whole part, so a part kept at one level is kept below it. A hole goes with its outer ring.
- **Points** are all kept at every level. Thinning them at coarse levels (one per grid cell, refining `ADD`, as the design note offers) isn't built.

## What a tile's rings can be

A tile's content is for a viewer to triangulate, and the tiler doesn't repair it, so a triangulator (CS-1799's first) must take all of this:

- **A simplified ring can cross itself**, and a hole can cross its outer ring: Douglas and Peucker's simplification keeps each position within the tolerance of the simplified ring, not the ring simple.
- **A clipped ring can run along the tile's edge with no area**: where a ring goes outside the box and comes back, the clipped ring follows the edge between the two crossings, so it can run out along the edge and back over the same line.
- **Winding is the input's**, never normalized: an outer ring and its holes turn whichever way the source has them.
- **Repeated positions stay** where the source repeats them; a test cuts lines and rings with repeated positions, and holes that touch their outer ring, and checks every tile against cutting the whole source.

## What it guarantees, and how the tests hold it

A slice is cut loosely (`src/slice.rs`): it holds whole source segments, never a position the tiler made, and beyond each run of segments that reach its box it keeps the anchors, each position more important than everything between it and the run. For each stretch it leaves out it keeps a gap: the stretch's largest importance and, for a ring, the angle the stretch turns around the box. So:

- **Every tile's content is exactly what cutting the whole source at that tile gives**, whichever slice it was cut from: the same positions, the same crossings, bit for bit. `tests/tiler.rs` builds whole trees on generated sources and compares every tile with a cut of the whole source.
- **Tile edges match:** two neighbors hold the same source positions where their buffered boxes overlap, bit for bit, and their lines cross the shared edge within 10⁻¹¹ degrees (a crossing is computed from a segment one tile may already have cut at its own buffered edge: a few units in the last place).
- **Features don't vanish between levels:** a feature that reaches a tile's own box is in one of its children. This holds while the buffer is at least twice the tolerance (the defaults are 64 and 3), which every job checks.
- **An overzoomed tile matches its parent's content clipped to its box:** the same features and positions, with crossings on its edge within 2⁻⁴⁰ of the world's width (about 36 µm at the equator).

Removing the anchors or the rings' angles fails these tests; each was tried.

The tests run on generated data, from a seeded generator: there is no reader yet to hand the tiler a recorded GeoJSON file or recorded MVT tiles. Recorded data, with features across the antimeridian, comes with the first reader (CS-1799).

## The slice format, version 0.1

A slice comes back from the host, so `Slice::decode` checks it as untrusted input: every count against a named limit and the bytes left before anything is sized by it, every offset, every kind and every number, with refusals as fixed text. `Slice::encode` refuses a slice that decode would refuse for its size. All numbers little-endian.

| Field          | Type                 |                                                                                       |
| -------------- | -------------------- | ------------------------------------------------------------------------------------- |
| Magic          | u32                  | `CRTS`                                                                                |
| Version        | u16, u16             | major 0, minor 1; another major is refused                                            |
| Scheme         | u8                   | 1 geographic, 2 Web Mercator                                                          |
| Has a cut box  | u8                   | 0 or 1, then two bytes of 0                                                           |
| Cut box        | f64 × 4              | west, south, east, north in the plane                                                 |
| Floor          | f64                  | −1, or the importance at or below which positions were left out (a generalized slice) |
| Counts         | u32 × 3              | features, parts, positions                                                            |
| Per feature    | u64, u8              | key; kind (1 points, 2 lines, 3 polygons)                                             |
| Feature parts  | u32 × (features + 1) | offsets into the parts                                                                |
| Per part       | u8, f64              | kind (1 points, 2 line, 3 outer ring, 4 hole); its whole length or area               |
| Part positions | u32 × (parts + 1)    | offsets into the positions                                                            |
| Per position   | f64 × 6              | x, y, height; importance; gap (−1 for none); the gap's angle, radians                 |

## Limits

A slice is at most `MAX_SLICE_BYTES` (64 MiB, as the source framework's `MAX_STATE_BYTES`); features and parts at most `MAX_FEATURES`, positions at most `MAX_ACCESSOR_COUNT` (the decoded tile's limits). `Features` built by hand are checked before a job reads them (`Features::check`: the columns' lengths, the offsets, the kinds, closed rings, finite positions), and refused by name. Options are checked too: `index_slice_bytes` at most `MAX_SLICE_BYTES`, and the buffer at least twice the tolerance.

Every job charges the job's `Budget` (the trust boundary's bytes, CS-1512) before it allocates for what its input states, including the corners a ring's turn around a tile adds. A cut counts the positions it keeps before it charges them, and a copy of a source's features is charged as well. `Index::build` charges the most it holds at once: the whole source's slice, one level's slices and the next's, and the generalized slice; a slice is released once its children are cut. Measured on short lines in a 0.5° × 0.5° box, with the default options:

| Positions | As one slice | Coarse level | Tiles | Charged |
| --------- | ------------ | ------------ | ----- | ------- |
| 600,000   | 27 MiB       | 10           | 16    | 115 MiB |
| 1,500,000 | 68 MiB       | 11           | 49    | 289 MiB |

A polygon over nearly the world beside 600,000 positions in a 4° × 4° box builds at level 7, with 32,768 tiles, in 97 MiB. A job's budget is 1 GiB (`JOB_BYTES`). An index is refused when a coarse tile's slice at `max_level`, or the generalized slice, is past `MAX_SLICE_BYTES`: the generalized slice keeps every point, since points aren't thinned, so 1.5 million points are refused.

Simplification's work is bounded as well: a line or ring that would need more than `WORK_PER_POSITION` (32) times `n (log₂ n + 1)` distance measurements, which only a part shaped to make Douglas and Peucker's recursion quadratic does, is refused.

## Not here

- **Writing decoded tiles** from a tile's content (points, lines with primitive restart, polygons triangulated) isn't built: it is the readers', and no reader uses the tiler yet (CS-1799 is the first).
- **Job types** in the WebAssembly module and the C interface: the readers' jobs call the tiler.
- **The antimeridian** isn't handled: positions aren't wrapped, so a feature that crosses it spans the world the other way. A reader must split it first.
- **Reprojection:** the tiler never reprojects. A geographic tree takes EPSG:4979 positions; a Web Mercator tree takes positions in its plane (`Scheme::project`).
