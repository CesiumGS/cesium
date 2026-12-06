# cesium-decoded-tile: the decoded tile, payload format 0.2

The decoded tile is cesium-runtime's one tile output, for every source and every viewer (CS-1787 D; the owner's "one pipeline" note on CS-1649). A source reader (`crates/source`), and later the 3D Tiles decoder (`crates/tiles`), writes it; a viewer reads it in place, as typed arrays over its buffer. No glb is written and parsed per tile: CS-1794's spike measured reading it in place as the fastest way into 2.0 on both of its inputs.

It is glTF-shaped: meshes, primitives and accessors, with feature ID sets and property tables in the EXT_mesh_features and EXT_structural_metadata model, a float64 origin per tile and optional float64 source columns. It is one of the runtime's payload formats, with its own `major.minor` version (CS-1779). This file is the format's text; `src/lib.rs` holds its numbers.

## One buffer, no addresses

A decoded tile is one buffer: a header, eight tables, and each accessor's data. Every place in it is an offset from its first byte, never an address. So it reads the same in the module's memory, copied out into an `ArrayBuffer`, or transferred to another thread.

All numbers are little-endian. The buffer's length is a multiple of 8, and it starts on a multiple of 8 wherever it is. Every table and every accessor's data starts on a multiple of 8 from the buffer's start, so a typed array of any component type can view it in place.

## The lifetime rule

- **In the runtime.** A tile's buffer is allocated once, at its final size, and never grows, shrinks or moves. A job's result holds it. Its address (`cesium_runtime_result_data`) and its bytes stay valid and unchanged from the call that returns the result until the host releases the result (`cesium_runtime_result_release`), once. Nothing may read it after the release.
- **In JavaScript.** A typed array over a WebAssembly module's memory is detached when the memory grows, which any later call into the module that allocates may do. The address doesn't change: read the tile again from the same address after each call into the module (`readDecodedTile(memory.buffer, address, length)` in `wasm/cesium_runtime_tile.js`).
- **On a worker.** The job type copies the buffer out of the module's memory once, into a fresh `ArrayBuffer`, releases the result, and transfers the copy. The copy is the host's from then on.

CS-1794's spike kept its origin by address inside a struct that then moved, and the address went stale. Here the origin is a value in the header and nothing is held by address, so the bug has nowhere to live. `tests/decoded_tile.rs` moves a tile and reads it at the same address; 2.0's `test/runtimeSourceFramework.test.ts` grows the module's memory under a tile and reads it again.

## Header (144 bytes in 0.1 and 0.2)

| Offset | Type                | Field                                                                               |
| ------ | ------------------- | ----------------------------------------------------------------------------------- |
| 0      | u32                 | Magic, `CRDT` (0x54445243)                                                          |
| 4      | u16                 | Major version (0)                                                                   |
| 6      | u16                 | Minor version (2)                                                                   |
| 8      | u32                 | Header bytes (144 in 0.2)                                                           |
| 12     | u32                 | Total bytes                                                                         |
| 16     | f64 × 3             | The origin, EPSG:4978 meters                                                        |
| 40     | u32                 | The source CRS: the EPSG code of every `_SOURCE_POSITION`; 0 when the tile has none |
| 44     | u32                 | Reserved, 0                                                                         |
| 48     | 8 × (u32, u32, u32) | Each table's offset, count and stride, in the order below                           |

## Tables

Each record is a run of u32 words. A record's stride is in its table's descriptor, so a newer minor version can add words at the end of a record and an older reader still reads the words it knows; a newer reader reads a word past an older record's stride as `NONE`. `NONE` is 0xFFFFFFFF.

| Table              | Stride in 0.2      | Words                                                                                                                                                                                      |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0, strings         | 1 (count is bytes) | UTF-8 bytes every name points into, as (offset, length) from this table's start                                                                                                            |
| 1, accessors       | 16                 | offset of its data (from the buffer's start), count of elements, component type, components per element (1, 2, 3, 4, 9 or 16)                                                              |
| 2, meshes          | 16                 | name (offset, length), first primitive, primitive count                                                                                                                                    |
| 3, primitives      | 28                 | mode (glTF's numbers, 0 to 6), flags (bit 0: primitive restart), indices (an accessor, or `NONE`), first attribute, attribute count, first feature ID set, feature ID set count            |
| 4, attributes      | 12                 | semantic (offset, length), accessor                                                                                                                                                        |
| 5, feature ID sets | 24                 | feature count, attribute (an accessor, or `NONE` for implicit IDs: the vertex's index), property table (or `NONE`), null feature ID (or `NONE`), label (offset, length; length 0 for none) |
| 6, property tables | 28 (20 in 0.1)     | name (offset, length), rows, first property, property count, source IDs (an accessor, or `NONE`), source IDs' validity (an accessor, or `NONE`)                                            |
| 7, properties      | 24                 | name (offset, length), type, values (an accessor), string offsets (an accessor, or `NONE`), validity (an accessor, or `NONE`)                                                              |

**Component types** are the decoded tile's own numbers, not glTF's GL enums (glTF's accessors have no 64-bit types, and its metadata names its types as strings): 1 I8, 2 U8, 3 I16, 4 U16, 5 I32, 6 U32, 7 I64, 8 U64, 9 F32, 10 F64.

**Semantics** are glTF's, plus:

- `POSITION`: required on every primitive. F32, three components: EPSG:4978 meters from the tile's origin.
- `_FEATURE_ID_0`, `_FEATURE_ID_1`, …: per-vertex feature IDs, U8, U16 or U32, as EXT_mesh_features names them. A feature ID set's attribute is one of its primitive's `_FEATURE_ID_n` accessors.
- `_SOURCE_POSITION`: optional. F64, three components, in the header's source CRS, as the source gave them: for snapping and draping at the source's precision. EPSG:4979 is longitude and latitude in degrees and height in meters, in that order, as 2.0's `FeatureBatch` has it.

**Primitive restart** (the flag): an index of the index type's largest value ends one strip or loop and starts the next. Only LINE_STRIP, LINE_LOOP, TRIANGLE_STRIP and TRIANGLE_FAN with indices take it. Cesium's vector drafts (CS-1789) draw lines as LINE_STRIP with primitive restart.

**Property types** (EXT_structural_metadata's):

- 1, SCALAR: one value per row, of the values accessor's component type.
- 2, BOOLEAN: one bit per row, least significant bit first, in a U8 accessor of `ceil(rows / 8)` bytes.
- 3, STRING: UTF-8 bytes in a U8 accessor, and `rows + 1` U32 offsets into them, from 0 to the bytes' length. Each row's text is valid UTF-8.

**Source IDs** (0.2): each row's ID in its source, such as an MVT feature's `id`: a U64 accessor of one element per row, in the property table's own slot, apart from its properties, so a property of any name (`id` too) is just a property. Their validity is a U8 accessor of `ceil(rows / 8)` bytes, one bit per row, set where the row has an ID; `NONE`: every row has one. A table with no source IDs has `NONE` in both words. They are the source's identifiers, not EXT_mesh_features' feature IDs, which number a table's rows.

**Validity**: a U8 accessor of `ceil(rows / 8)` bytes, one bit per row, least significant first, set where the row has a value. `NONE`: every row has one. A row without a value holds zero, false or empty text. (A glb packed from a decoded tile for the 3D Tiles validator, a test aid only under CS-1788, writes these rows as the property's `noData`, as CS-1755's section 6.2 has it.)

## What the builder checks

`TileBuilder` checks a tile before it packs it, so a viewer reading the runtime's tile never reads out of bounds through it:

- every accessor's length is a whole number of elements, and its count is under `MAX_ACCESSOR_COUNT`;
- every primitive has `POSITION` (F32, three components), every attribute has the same count, and no semantic appears twice;
- every index is below the vertex count, or is the restart value where restart is set; indices are U8, U16 or U32;
- every feature ID is below its set's feature count, or is its null feature ID; a set's feature count is at most its property table's rows;
- every property's columns fit its rows, and a string column's offsets run in order over UTF-8;
- no property table names one property twice, a table's source IDs are one U64 per row (with a validity bit per row), and a tile with `_SOURCE_POSITION` states its source CRS.

`TileView` (Rust) and `readDecodedTile` (JavaScript) read a payload back. They check its structure (the magic, the major version, every table's and every accessor's bounds and alignment, every reference between tables, every name's UTF-8) and refuse a payload that fails, without panicking or reading out of bounds. They don't check each index or feature ID again: the builder did.

## Limits

Every count a source states is checked against a named limit, and every allocation it drives is charged to the job's byte budget before it is made, in the trust boundary's one unit, bytes (CS-1512). A refusal is fixed text naming the limit, never the source's content.

| Limit                | Value   | What it bounds                                                                                                  |
| -------------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `JOB_BYTES`          | 1 GiB   | What one job may allocate for what its source states, the finished tile included                                |
| `MAX_TILE_BYTES`     | 512 MiB | One decoded tile's buffer (the format's own ceiling is 4 GiB, since offsets are u32)                            |
| `MAX_ACCESSOR_COUNT` | 2^28    | Elements in one accessor, as 2.0's content limits                                                               |
| `MAX_FEATURES`       | 2^24    | Features in one feature ID set and rows in one property table: feature IDs pass through float32 in some viewers |
| `MAX_TABLE_ENTRIES`  | 2^16    | Entries in any one table                                                                                        |
| `MAX_NAME_BYTES`     | 32,768  | A name's UTF-8 bytes, as the trust boundary's limit on a key                                                    |

The source framework adds its own (`crates/source`): `MAX_NEEDS` (4,096 needs in one step or one tile) and `MAX_STATE_BYTES` (64 MiB for a state or an index the host holds), and each reader its format's.

## Precision

A position is a float32 offset from the tile's float64 origin (`Placement`, over the math crate's ellipsoid, CS-1825). It is rounded once, by at most half a float32 step at its magnitude: 0.25 mm for offsets under 8,192 m, 0.5 mm under 16,384 m and 1 mm under 32,768 m. That is the rounding of the stored number; a position's accuracy is its source's. The source's own float64 coordinates ride along in `_SOURCE_POSITION` where a reader writes them.

## Versions

A minor version only adds: words at the end of a record or of the header (each states its size), a table, a component type, a semantic, a property type. A reader refuses another major version by name, and reads a newer minor version's records by their stated stride; a word past an older minor version's stride reads as `NONE`. `tests/decoded_tile.rs` reads a payload rewritten with longer records, and one rewritten as 0.1. Until 1.0, a host pins one exact runtime release.

- **0.2** (CS-1798): a property table's record adds its source IDs and their validity (20 to 28 bytes), so an MVT feature's `id` has a slot of its own instead of a property column.

## Not decided here

- **Images in a decoded tile:** whether the tile carries an image's bytes for the viewer's platform decoder, or pixels the runtime decodes, is CS-1649's decision 10.4. Format 0.2 has no image table; one comes as a minor version.
- **`EXT_mesh_polygon`'s polygon ranges**, instancing, multiple contents per tile and the 3D Tiles payloads' extensions: each comes with the reader or decoder that needs it, as a minor version.
- **The session and the tile pipeline** (CS-1649's decisions 10.2 to 10.7): decision 10.1 is answered A (CS-1833), a stateful session in a worker with decode as a pure job; the decoded tile is what a decode job returns under any of them.
- **Normalized or quantized accessors** (glTF's `normalized` flag, KHR_mesh_quantization): format 0.2 has neither; CS-1844 adds them as a minor version.
