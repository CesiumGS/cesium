# cesium-3d-tiles: the 3D Tiles decoder, and the tile table, payload format 0.1

The 3D Tiles decoder parses a tileset's JSON in a job and flattens its tree into the tile table (CS-1437, the owner's answer to CS-1436: "Yes, in the runtime"). The tile table is a tile tree as plain data: a struct of arrays, one column per field, plus a string table, in one buffer. Only that buffer crosses to a viewer, transferred; no viewer parses tileset JSON on its main thread. Content payloads (glTF, b3dm, i3dm, cmpt, pnts) come with their own item, into decoded tiles (`crates/decoded-tile`).

It is one of the runtime's payload formats, with its own `major.minor` version (CS-1779). This file is the format's text; `src/lib.rs` holds its numbers. Like every payload format before the owner stabilizes a release, it may change freely (CS-1648's pre-release rule).

## The job

`cesium_runtime_tileset_decode(json, json_len)` in the WebAssembly module (`crates/wasm/src/tileset.rs`), and `cesium-runtime:tileset-decode` among the job types (`wasm/cesium_runtime_jobs.js`): the tileset JSON's bytes in, as fetched; the tile table out, or a refusal's fixed text. The JSON is untrusted input:

- It is parsed by `src/json.rs`, a strict RFC 8259 parser written for this job (no third-party crate), nesting at most `MAX_JSON_DEPTH` (512) arrays and objects. Every allocation the decoder makes is charged to the job's byte budget (`JOB_BYTES`, 1 GiB) before it is made, by the capacity it reserves: the parser's scratch stacks and the table's columns as they grow (doubling, so the charge is what the vector holds, not its length), each array's and object's own vector at its exact size, an unescaped string at its escaped length (which bounds it), a copy of input with invalid UTF-8 at its exact length, and the table itself. The WebAssembly job charges the host's copy of the input too.
- The tree is parsed whole before it is flattened, so a job's peak is the parsed value tree beside the table: several times the JSON's size. After a job that leaves the module's memory past `KEEP_MEMORY_BYTES` (64 MiB), a worker drops its instance, and the next job makes a fresh one (`wasm/cesium_runtime_jobs.js`): the memory goes back instead of staying at the peak.
- It reads what `JSON.parse` reads after a `TextDecoder`, with the same results: numbers rounded to the nearest double, a later duplicate key winning, a leading byte-order mark dropped, and invalid UTF-8 replaced by U+FFFD. One difference: an escaped lone surrogate (`"\uD800"`) becomes U+FFFD, since a Rust string can't hold one.
- A tileset is at most `MAX_TILESET_BYTES` (256 MiB) of JSON and `MAX_TILES` (2^24) tiles, and its top-level `extensions` at most `MAX_EXTENSIONS_BYTES` (1 MiB) of JSON text, since a viewer parses that text on its main thread. Past any of them, it is refused.
- A refusal is fixed text that names the rule broken, never the input.

## What is read, and how

The table carries the fields a viewer reads to select and request tiles. Where the old path (2.0's `JSON.parse` and its tile constructor) took a field as written, the decoder does the same; where the old path took a value of the wrong type and went on with `NaN` or a coerced number, the decoder refuses the tileset.

- **Null is absent**, for every field, as the old path's `??` and truthiness tests read it.
- **`refine`**: `ADD` or `REPLACE` in any case; another string inherits the parent's, as in the old path. Not a string: refused.
- **`geometricError`**, the tileset's and each tile's: a number, or NaN in the table when not given. Not a number: refused.
- **`transform`**: at least 16 numbers, of which the first 16 are kept. Fewer, or not numbers: refused.
- **Bounding volumes** (`boundingVolume`, `viewerRequestVolume`, a content's `boundingVolume`): each of `box` (12 numbers), `region` (6) and `sphere` (4) that is given, the first that many numbers of each. A kind given with too few numbers, or with something other than numbers: refused. A tile's bounding volume with none of the three kinds: refused ("tile has no supported bounding volume", the old path's words). Members other than the three kinds (an extension's volume) aren't carried, so a viewer's key that stringifies a volume as written, as 2.0's `Tile.headerKey` does, sees only the kinds' numbers.
- **Contents**: `content` alone when a tile gives it; otherwise 3D Tiles 1.1's `contents`, or `3DTILES_multiple_contents`' `contents` (its early drafts' `content`). Each content's `uri` (or 1.0's `url`) and its bounding volume.
- **Implicit tiling**: `implicitTiling` or `3DTILES_implicit_tiling`, with its subdivision scheme, subtree levels, available levels and subtrees' URI template, each kept when it has its type (0 or `NONE` otherwise). CS-272's tree parts read them; implicit subtrees join the same table then, as section 4.1 of `docs/design/tile-pipeline-in-cesium-runtime.md` in Cesium 2.0's repository has it.
- **The tileset's own fields**: `asset.version`, `asset.gltfUpAxis`, `extensionsRequired`, and the top-level `extensions` as their JSON text, exactly as written in the input, at most `MAX_EXTENSIONS_BYTES`. A viewer hands those out as objects to applications, so they stay JSON.

The tree is written **breadth first**: the root is row 0, and each tile's children are one run of rows after every row before them. So a parent always comes before its children, and a viewer can build its tiles in row order, a run of rows at a time.

## One buffer, no addresses

A tile table is one buffer: a header and 25 columns. Every place in it is an offset from its first byte, never an address, so it reads the same in the module's memory, copied out into an `ArrayBuffer`, or transferred to another thread. All numbers are little-endian. The buffer's length is a multiple of 8, and every column starts on a multiple of 8, so a typed array of its element type can view it in place.

The lifetime rule is the decoded tile's (`crates/decoded-tile/README.md`): in the runtime, the table is allocated once at its final size and never moves until its result is released; on a worker, the job type copies it out once into a fresh `ArrayBuffer`, releases the result, and transfers the copy.

## Header (264 bytes in 0.1)

| Offset | Type            | Field                                                                  |
| ------ | --------------- | ---------------------------------------------------------------------- |
| 0      | u32             | Magic, `CRTT` (0x54545243)                                             |
| 4      | u16             | Major version (0)                                                      |
| 6      | u16             | Minor version (1)                                                      |
| 8      | u32             | Header bytes (264 in 0.1)                                              |
| 12     | u32             | Total bytes                                                            |
| 16     | f64             | The tileset's geometric error; NaN when not given                      |
| 24     | u32             | Flags: bit 0, every byte of the strings column is ASCII                |
| 28     | u32             | Column count (25 in 0.1)                                               |
| 32     | u32, u32        | `asset.version`: offset and length in the strings column               |
| 40     | u32, u32        | `asset.gltfUpAxis`                                                     |
| 48     | u32, u32        | The top-level `extensions`, as JSON text                               |
| 56     | u32, u32        | Reserved, 0                                                            |
| 64     | 25 × (u32, u32) | Each column's offset from the table's start, and its count of elements |

A string is an (offset, length) pair into the strings column, in bytes of UTF-8; `NONE` (0xFFFFFFFF) as the offset means none. The ASCII flag tells a reader whose strings are UTF-16 (JavaScript) that a string's byte offsets are its UTF-16 offsets too, so it can decode the column once and slice it.

## Columns

`NONE` is 0xFFFFFFFF wherever a reference is optional. "Per tile" columns have one element per tile, row 0 the root; the others have one per volume, content, implicit tiling or required extension, as their tile columns reference them.

| #   | Column                    | Type | Per             | What                                                                                                                |
| --- | ------------------------- | ---- | --------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0   | strings                   | u8   | byte            | The UTF-8 bytes every string points into                                                                            |
| 1   | numbers                   | f64  | number          | Transforms' and volumes' numbers                                                                                    |
| 2   | tile parent               | u32  | tile            | Its parent's row; `NONE` for the root                                                                               |
| 3   | tile first child          | u32  | tile            | Its first child's row; `NONE` without children                                                                      |
| 4   | tile child count          | u32  | tile            | Its children: rows first to first + count − 1                                                                       |
| 5   | tile flags                | u32  | tile            | Bits 0 and 1: refinement, 1 `ADD`, 2 `REPLACE`, 0 its parent's. Other bits 0                                        |
| 6   | tile geometric error      | f64  | tile            | As written; NaN when not given                                                                                      |
| 7   | tile transform            | u32  | tile            | Where its 16 numbers start in `numbers` (column-major, as written); `NONE` without one                              |
| 8   | tile volume               | u32  | tile            | Its bounding volume's row                                                                                           |
| 9   | tile request volume       | u32  | tile            | Its viewer request volume's row, or `NONE`                                                                          |
| 10  | tile first content        | u32  | tile            | Its first content's row; `NONE` without content                                                                     |
| 11  | tile content count        | u32  | tile            | How many contents                                                                                                   |
| 12  | tile implicit             | u32  | tile            | Its implicit tiling's row, or `NONE`                                                                                |
| 13  | volume kinds              | u32  | volume          | The kinds it gives, one bit each: 1 box, 2 region, 4 sphere; never 0                                                |
| 14  | volume numbers            | u32  | volume          | Where its numbers start in `numbers`: a box's 12, a region's 6, a sphere's 4, in that order, for each kind it gives |
| 15  | content URI               | u32  | content         | Its URI's offset in strings, or `NONE`; as written, relative to the tileset JSON's own address                      |
| 16  | content URI bytes         | u32  | content         | Its URI's length                                                                                                    |
| 17  | content volume            | u32  | content         | Its bounding volume's row, or `NONE`                                                                                |
| 18  | implicit scheme           | u32  | implicit tiling | 1 `QUADTREE`, 2 `OCTREE`, 0 neither                                                                                 |
| 19  | implicit subtree levels   | u32  | implicit tiling | `subtreeLevels`; 0 when not a whole number                                                                          |
| 20  | implicit available levels | u32  | implicit tiling | `availableLevels`; 0 when not a whole number                                                                        |
| 21  | implicit subtrees         | u32  | implicit tiling | Its subtrees' URI template's offset in strings, or `NONE`                                                           |
| 22  | implicit subtrees bytes   | u32  | implicit tiling | That template's length                                                                                              |
| 23  | required extension        | u32  | name            | A name in `extensionsRequired`: its offset in strings                                                               |
| 24  | required extension bytes  | u32  | name            | Its length                                                                                                          |

A region's numbers are west, south, east and north in radians, then the minimum and maximum height in meters, as 3D Tiles writes them. A box's and a sphere's are in the tile's own coordinates, before its transform.

## Reading it

A reader checks a table before it reads it, as a table can come from anywhere: at least this version's whole header (264 bytes) before any of it is read, the magic, the major version, the header's sizes (in 64-bit arithmetic, so a 32-bit reader can't overflow); every column inside the table and aligned; the per-tile columns all one length, and the others each as long as their kind; each tile's parent before it; the child ranges one partition of the rows after the root (their counts sum to the tiles less one, and every row in a tile's range names that tile as its parent); children, contents, volumes, implicit tilings, numbers and strings each inside their column; the extensions' text at most `MAX_EXTENSIONS_BYTES`. After that, no field can lead outside the table. `src/view.rs`'s `TableView` does this for the runtime's own tests and for native hosts; Cesium 2.0 reads with its own reader, `packages/core/src/streaming/tileTable.ts`.

## Versions

A minor version only adds: a column at the end (the header states how many), a field in the header's reserved bytes or after the descriptor array (the header states its size), a flag bit, a volume kind bit. A reader of 0.1 reads every 0.x table and ignores the columns, header fields and flag bits it doesn't know. A volume kind bit it doesn't know is different: a 0.1 reader refuses a table with a volume that gives only kinds it doesn't know, since that volume has no numbers it can use (a volume beside a known kind is read, the unknown kind ignored). Another major version is refused by name.

## Tests

`tests/tile_table.rs` decodes tilesets and reads them back field for field through `TableView`, with each refusal, and feeds `TableView::new` truncated and mutated tables from a seeded generator (each is refused or read whole, never a panic); `src/json.rs` tests the parser against what `JSON.parse` takes and refuses, and what it charges. Cesium 2.0's `test/tileTable.test.ts` is the conformance test: every tileset JSON among its test fixtures, hand-written tilesets for each field and option, and a seeded tree of 5,461 tiles, decoded through the old path and through the table, give the same tiles; and `test/tileTableWorker.test.ts` runs the job type on worker threads.
