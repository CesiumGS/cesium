# Apache Arrow's C Data Interface and GeoArrow for cesium-runtime's column payloads, and what stays the runtime's own (design note, 2026-12-05)

**What this holds:** The design CS-1941 asks for. The owner asked on 2026-12-05 whether the overall design reinvents anything an open standard would replace or improve, and a survey of the design notes found this case: cesium-runtime hands its hosts typed columns in formats of its own, where Apache Arrow's columnar format and its C Data Interface are an open standard for exactly that, and GeoArrow is Arrow's community extension for geometry. This note maps each of the runtime's column payloads onto Arrow, one at a time (section 3), says what stays the runtime's own and why (section 4), costs the crossing, with a measurement in Dyno (section 5), and says how CS-1779's payload versioning would change (section 6). Each choice is given as options with a recommendation, and section 7 records the owner's answers of 2026-12-05. What Arrow buys is interop for native hosts, at the cost of a second export path; it is judged again when a real host asks. **No Arrow library is added.**

**Read first:** "At a glance" (section 1), the measurement (section 5.3), the decisions (section 7) and "Not decided here" (section 10).

**What it read.** Main at `69f26a781a`, 2026-12-05, and the time side channel on `hitld/CS-1804-time-side-channel` at `0e895d6269` (not yet on main). A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Every fact about Arrow, GeoArrow and their libraries cites a source in `handbook/src/sources.ts` by its key (`arrowColumnar`, `arrowCData`…), with its URL and the date it was read; section 9 lists them. "Can't tell" means the sources read don't say. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 7.
- _Deferred_: the owner left it to a later item, in section 7.

**Its inputs:**

- CS-1941's done-when, and the owner's question of 2026-12-05 that led to it.
- CS-1648: cesium-runtime is pre-release. Its API, payloads and C exports change freely until the owner stabilizes a release, so no choice here is a one-way door.
- CS-1779 (_decided_): a C interface over the WebAssembly module's job types and plain-data payloads, with a cbindgen header checked in CI; the C interface, each payload format and each styling language carry their own `major.minor`, minor versions only add, an unknown version is refused by name, and hosts pin one exact runtime release until 1.0.
- CS-1787 D (_decided_): the decoded tile is the runtime's one tile output for every viewer, glTF-shaped, read in place. CS-1794 measured reading it in place as the fastest way into 2.0 on both of its inputs.
- CS-1788 C (_decided_): every time-bound value goes in the time side channel, plain columns, evaluated each tick.
- CS-1792 (_decided_): battle-tested crates only, each reviewed for security, readers sandboxed.
- The payloads' own texts: `docs/design/cesium-runtime-and-cesium-native.md` section 5; `cesium-runtime/crates/style-tree/src/table.rs`; `cesium-runtime/crates/c/src/lib.rs`; `cesium-runtime/crates/decoded-tile/README.md`; `cesium-runtime/crates/time-channel/README.md` (on CS-1804's branch); `docs/design/tile-pipeline-in-cesium-runtime.md` section 6.1; `docs/design/frames-graph-in-cesium-runtime.md` sections 5 and 6.

## 1. At a glance

| Payload | Crosses | As Arrow | Fits | Recommended |
| --- | --- | --- | --- | --- |
| Feature-table input and result columns (3.1) | Per content, at a style's evaluate | A struct of `float64`, fixed-size lists of `float64`, `int32`, `boolean`, and dictionary-encoded `utf8`; nulls as validity bitmaps | Every column's bits, except the string dictionary, which is rebuilt once per table | Own format; a C export as Arrow, built only when a native host asks (decision 7.1, B) |
| Time side channel: the channel `CRTC` (3.2) | Once per source, into the runtime | Several tables with references into a shared pool of numbers | Poorly: Arrow has no reference into a shared pool | Stays the runtime's own |
| Time side channel: evaluated columns `CRTV` (3.2) | Every tick | A struct per property of `fixed_size_list<float64>` values and a `uint8` status; availability as `arrow.bool8` (storage `Int8`) | Every byte as it is; the kinds' refusal rule differs | Stays the runtime's own |
| Tile session's tick columns (3.3) | Every tick, across a worker | Structs per view and per request; content keys as dictionary indices | The columns, but the C Data Interface can't cross a worker | Stays the runtime's own |
| Frames graph's placements (3.4) | Every tick, in place | A struct of `fixed_size_list<float64>[16]`, `uint8`, `uint32` | Every byte as it is | Own format (section 5.3 measures it both ways) |
| Decoded tile's property tables (3.5) | Per tile | Each property a primitive, `boolean` or `utf8` array over the tile's own bytes | Every byte as it is: validity, booleans and string offsets are already Arrow's | Own layout, which matches Arrow's; a view as Arrow in the C export, built only when a native host asks (decision 7.1, B) |
| Decoded tile's geometry tables (4.1) | Per tile | No model: Arrow has no mesh, and GeoArrow 0.2 has no triangle | No | Stays the runtime's own |

In one paragraph: the runtime's columns happen to be laid out as Arrow lays out its columns, bit for bit, almost everywhere. What Arrow would add is interop for native hosts: a self-describing schema and a C ABI that C, C++, Python and Rust hosts already read. It is not faster, safer or more trustworthy than the runtime's own formats. It costs a second export path to keep in step with the first, a struct tree and a release callback per crossing, a reader on the JavaScript side that no maintained library provides, and a second version to pin where GeoArrow is used. The owner's answers: keep the runtime's own formats as the primary ones, set no Arrow-layout rule (each payload chooses the layout its use needs), and build a C export of the once-per-content payloads as Arrow only when a native host asks (decisions 7.1 and 7.2). Arrow is judged again when a real host asks.

## 2. Arrow, its C interfaces and GeoArrow, as their specifications stand

### 2.1 The columnar format

- **Version and stability.** The columnar format is at version 1.5 (`arrowColumnar`). Since 1.0 it has had "five new minor versions and zero new major versions" (`arrowVersioning`, "Post-1.0.0 Format Versions"): 1.3 added run-end encoding, 1.4 the view layouts, 1.5 wider decimals. The format's version is separate from the libraries' versions: "multiple versions of the library may have the same format version". The guarantees: a newer library reads an older one's data while the major format version holds, and "an older client library must be able to either read data generated from a new client library or detect that it cannot properly read the data" (`arrowVersioning`, "Forward Compatibility"). A major version "indicates a disruption"; "We do not expect this to be a frequent occurrence."
- **Validity bitmaps:** one bit per value, "least-significant bit (LSB) numbering", 1 where the value is present. An array with no nulls "may choose to not allocate the validity bitmap" (`arrowColumnar`, "Validity bitmaps").
- **Booleans** are bit-packed in the same order (`arrowColumnar`, "Fixed-size Primitive Layout").
- **Strings** (`utf8`): `length + 1` offsets, signed 32-bit (64-bit for `large_utf8`), monotonic; the first need not be 0 but "we recommend normalizing the offsets to start at 0" (`arrowColumnar`, "Variable-size Binary Layout").
- **Fixed-size lists:** `FixedSizeList<T>[N]` holds value `j` at `j × N` of one child array, so interleaved lanes are a fixed-size list of the lanes' type (`arrowColumnar`, "Fixed-Size List Layout"; its own example is a 4×4).
- **Structs:** one child array per named field, each independent (`arrowColumnar`, "Struct Layout").
- **Dictionaries:** an integer index array, "preferably signed", 8 to 64 bits, into a dictionary array (`arrowColumnar`, "Dictionary-encoded Layout").
- **Alignment:** 8- or 64-byte alignment and padding are recommended for data in memory and enforced only for IPC (`arrowColumnar`, "Buffer Alignment and Padding").
- **Extension types:** a storage type with `ARROW:extension:name` and `ARROW:extension:metadata` in the field's metadata. A reader that doesn't know the name falls back to the storage type (`arrowColumnar`, "Extension Types"). Canonical ones start with `arrow.`: among them `arrow.fixed_shape_tensor` (a fixed-size list with a shape, stored row-major) and `arrow.bool8` (storage `Int8`: one byte per boolean, 0 false) (`arrowCanonicalExtensions`). None describes a mesh.

### 2.2 The C Data Interface

- **What it is:** two C structs, `ArrowSchema` (a format string, a name, metadata, flags, children, a dictionary, a release callback and private data) and `ArrowArray` (length, null count, offset, buffer and child counts, buffer and child pointers, a dictionary, a release callback and private data), for "zero-copy sharing … running in the same process" with "no explicit dependency on the Arrow software project" (`arrowCData`, "Goals").
- **Stable:** "Once this specification is supported in an official Arrow release, the C ABI is frozen": the structs never change, not even by an added member; new format strings and flags may be added (`arrowCData`, "Updating this specification").
- **Not between processes:** "Data sharing between distinct processes or storage persistence" is a non-goal (`arrowCData`, "Non-goals"). A pointer means nothing after a `postMessage` to a worker; Arrow's answer there is its IPC format, a serialization with FlatBuffers metadata, not the C Data Interface.
- **Ownership:** the consumer allocates the base struct; everything it points to is the producer's. The consumer calls only the base struct's `release`; the producer's release releases each child and sets `release` to NULL, which is what "released" means. A consumer may move a struct by copying its bytes and marking the source released; so no pointer in it may point inside the struct itself (`arrowCData`, "Memory management").
- **Formats:** `i` int32, `I` uint32, `C` uint8, `g` float64, `f` float32, `b` boolean, `u` utf8, `+w:N` a fixed-size list of N, `+s` a struct; a dictionary's format is its index type, with the values in `dictionary` (`arrowCData`, "Data type description – format strings").
- **Buffers:** alignment is "recommended, but not required", and a consumer "MAY decide not to support unaligned memory"; a validity buffer may be NULL when the null count is 0; a null count of -1 means "not yet computed" (`arrowCData`, "The ArrowArray structure").
- **WebAssembly and JavaScript:** the specification doesn't mention either. Its premise is a C FFI ("it should be almost as easy to translate the C definitions into the corresponding C FFI declarations", `arrowCData`, "Rationale"); JavaScript has none, so a JavaScript reader reads the structs' bytes from the module's memory and calls `release` through the module's function table (section 5.1).
- **The C Stream Interface** wraps a sequence of arrays behind `get_schema`, `get_next`, `get_last_error` and `release` callbacks (`arrowCStream`): one schema, then one array per call, the shape a per-tick payload would take. Its page carries no stability notice.
- **The C Device Data Interface** adds a device type and a sync event per array, so a buffer may live in GPU memory. It "should be considered experimental". Its device types include `ARROW_DEVICE_WEBGPU` (15), whose sync event is "N/A" (`arrowCDevice`). Nothing in the runtime's payloads lives in GPU memory today: the viewer uploads.

### 2.3 GeoArrow

- **Version:** 0.2 (`geoarrow`). Arrow's own list puts it under "Community Extension Types" as "not yet finalized" (`arrowCanonicalExtensions`).
- **Types:** `geoarrow.point`, `linestring`, `polygon`, `multipoint`, `multilinestring`, `multipolygon`, `geometry`, `geometrycollection`, `box`, `wkb` and `wkt` (`geoarrow`, "Extension names"): Simple Features and a box. No triangle, TIN, polyhedral surface or mesh.
- **Coordinates** are `double`, separated (a struct of x, y, z, m: recommended) or interleaved (`FixedSizeList<double>[n]`, named `xy`, `xyz` or `xyzm`). There is no float32 form.
- **CRS:** a `crs` key in the extension metadata, PROJJSON preferred, with an optional `crs_type`; axis order "always (longitude, latitude)". An `edges` key says whether edges are planar (omitted) or spherical or ellipsoidal.

### 2.4 The libraries a host or the runtime would use

| Library | Version, read 2026-12-05 | What it gives here | Notes |
| --- | --- | --- | --- |
| Apache Arrow JS (`apache-arrow`) | 21.2.0 (`arrowJs`) | Tables, and IPC (`tableFromIPC`) | No C Data Interface import found in its README or release notes. 227.5 kB minified, 51.8 kB gzipped (`arrowJsBundle`). Apache-2.0. |
| arrow-js-ffi | 0.4.3, 2025-08-28 (`arrowJsFfi`) | Reads `ArrowSchema` and `ArrowArray` from a WebAssembly memory into Arrow JS objects, copying by default | Pre-1.0. "does not release any WebAssembly resources": it never calls `release`. MIT. |
| nanoarrow | 0.9.0 (`nanoarrow`) | C helpers to produce and consume the C Data, Stream and Device interfaces and IPC; two files | "compiles into a few hundred kilobytes"; pre-1.0. Apache-2.0. |
| arrow-rs (`arrow`) | 60.2.0 (`arrowRs`) | `FFI_ArrowArray` and `FFI_ArrowSchema` behind the `ffi` feature | A release every month and a new major version "at most once a quarter" (61.0.0 planned for January 2027). Apache-2.0. Its size in a WebAssembly module: _can't tell_ (not built here: this item adds no dependency). |

## 3. Each payload, mapped

### 3.1 The feature-table input and the result columns

The evaluator's table (`crates/style-tree/src/table.rs`, _checked_) is named columns of one length and one string dictionary per table. As Arrow:

| The runtime's column | As Arrow | Bits the same? |
| --- | --- | --- |
| `Float { lanes: 1 }`, `f64` | `g` | Yes |
| `Float { lanes: n }`, `f64` interleaved | `+w:n` of `g` (a `vec3`, a color) | Yes |
| `Int`, `i32` | `i` | Yes |
| `Bool`, a `BitSet` of `u64` words, low bit first | `b` | Yes: on a little-endian machine a `u64` word's bit `i` is byte `i / 8`'s bit `i % 8` |
| `Str`, `u32` ids into the table's `strings` | A dictionary: `I` indices, `u` values | The indices, yes (unsigned is allowed, "preferably signed"). The values, no: `strings` is a `Vec<String>`, so an export builds the bytes and `rows + 1` offsets once per table |
| `valid: Option<BitSet>` | The validity bitmap, or NULL | Yes |
| The table | A struct (`+s`) of named children, `rows` long | Yes |

The result columns cross the C interface today as `cr_column` (a pointer, a count, a kind; only `CR_COLUMN_F32` exists so far) inside a `cr_result` the host releases once (`crates/c/src/lib.rs`, _checked_). That is the C Data Interface's shape without its schema: a release per result, borrowed column views valid until it. As Arrow, a result is a struct array with one child per output, and `cr_result_release` becomes the base struct's `release`.

What doesn't map, and needn't: the GPU form (`pack_tables` in `crates/style-tree/src/wgsl.rs`, _checked_) narrows floats to `f32`, writes a string id as an `i32` with −1 for none, and bit sets as `u32` words. That is a storage buffer's layout, not a host's payload, and stays the runtime's.

**Cost per crossing:** these cross once per content (a tile, a layer) at an evaluate, not per tick, so a schema and a struct tree per crossing are small beside the evaluate. **Verdict:** fits. A C++ or Python host that already reads Arrow (an Omniverse extension, a data pipeline) gets the table without a binding of its own. _Design._

### 3.2 The time side channel (`CRTC` and `CRTV`)

**The channel (`CRTC`)** is one buffer of eight tables (objects, intervals, properties, rows, segments, sampled records, numbers, strings), each record pointing into the next by index, and every sampled record into one shared pool of numbers (`crates/time-channel/README.md` on CS-1804's branch, _checked_). As Arrow it would be a struct of several list and struct arrays whose `u32` fields still index into other arrays, since Arrow has no type for a reference into a shared pool. That keeps the bytes but drops what the format's reader is for: `ChannelView::new` checks every reference, ordering and the work limit (`MAX_EVALUATE_WORK`) before an evaluate. No host reads a channel: a reader in the runtime writes it, the evaluator in the runtime reads it, and the host only holds it. **Verdict:** stays the runtime's own.

**The evaluated columns (`CRTV`)** cross every tick. As Arrow, one struct, `objects` long:

- `available`: one `u8` per object, 1 or 0 → `arrow.bool8` (storage `Int8`, which is the same bytes for 0 and 1), or a `boolean` built from them (a pass and a buffer per tick).
- Each property → a struct of `values` (`+w:components` of `g`, NaN in a row without a value) and `status` (`C`). The status's reason (`no-interval`, `before-samples`…) has no Arrow form but a column; Arrow's validity could say only "no value", and would cost a bitmap built each tick.
- The time evaluated and the property's kind (plain, unit quaternion) → field metadata, or an extension type per kind.

Every byte maps as it is. One rule doesn't: a `CRTV` reader refuses a property of a kind it doesn't know, since it can't tell what the values mean (`crates/time-channel/README.md`, "Status"); an Arrow reader that meets an unknown extension type reads its storage type instead (`arrowColumnar`, "Extension Types"). An Arrow form would have to say that this extension is refused, not ignored, which generic Arrow readers won't honor. **Verdict:** keep the own format; its columns happen to match Arrow's layouts. _Design._

### 3.3 The tile session's tick columns

The tick's inputs and outputs (`docs/design/tile-pipeline-in-cesium-runtime.md`, section 6.1, _checked_) are views, interest regions, the grant and feedback in; draws per view, requests, cancels, evictions and stats out. Each is a struct of `float64`, `uint32` and `uint8` columns, with draws as a list per view and content keys as indices into the tile table's string table, which maps to a dictionary.

Two things don't fit:

- **The crossing is between threads.** Under CS-1649's decision 10.1 A (answered A, CS-1833) the session lives in a worker of its own, and the tick's payload crosses by `postMessage`. The C Data Interface is in-process only (section 2.2): its pointers mean nothing on the other thread. The Arrow form there is IPC, a serialization the tick's typed arrays don't need. Only a native host calling the session in place could take the C Data Interface.
- **The dictionary rides with every array.** An `ArrowArray`'s dictionary is part of each exported array; the C Data Interface has no dictionary ids or deltas (IPC does). A request list exported each tick would carry the whole string table's pointer and length each time, and a careful consumer would check it each time.

The payloads are small (tens to hundreds of rows a tick), so the fixed cost per crossing dominates (section 5.3). **Verdict:** stays the runtime's own. _Design._

### 3.4 The frames graph's batched placements

A tick query (`docs/design/frames-graph-in-cesium-runtime.md`, section 5.1, _checked_) takes a handle column and returns a matrix (16 `float64`), a status and a revision per row, in one call on the engine's thread (its decision 11.1, recommended A). As Arrow: a struct of `matrix` (`+w:16` of `g`), `status` (`C`) and `revision` (`I`). `arrow.fixed_shape_tensor` with shape `[4, 4]` would name the matrix, but it stores row-major and the runtime's matrices are column-major, so it would need its `permutation` metadata or a transpose; a plain fixed-size list says less and costs nothing.

Batched transforms carry N points: `+w:3` of `g`, or `geoarrow.point` interleaved as `xyz`. GeoArrow's `crs` is a PROJJSON CRS; a reference frame in the graph (an anchor, a body-fixed or inertial frame at a time, a viewer's edge) has no PROJJSON, so the point type would carry no `crs` and add only a name.

Every byte maps as it is. This is the payload section 5.3 measures both ways, since it is the one that crosses in place, synchronously, every tick, where a fixed cost per crossing shows most. **Verdict:** see section 5.3.

### 3.5 The decoded tile's property tables

The decoded tile's properties (`crates/decoded-tile/README.md`, "Tables" and "Property types", _checked_) were written to Arrow's layouts:

| The decoded tile's | Arrow's | Bits the same? |
| --- | --- | --- |
| SCALAR, of a component type I8 to F64 | `c`, `C`, `s`, `S`, `i`, `I`, `l`, `L`, `f`, `g` | Yes |
| BOOLEAN, one bit per row, least significant first, `ceil(rows / 8)` bytes | `b` | Yes |
| STRING, UTF-8 bytes and `rows + 1` `u32` offsets from 0 | `u`, `int32` offsets | Yes: a tile is at most 512 MiB (`MAX_TILE_BYTES`), so every offset is below 2³¹ and its `u32` bits are its `int32` bits |
| Validity, a `u8` accessor, least significant first, set where the row has a value | The validity bitmap | Yes |
| Every accessor's data on a multiple of 8 from the buffer's start | Alignment recommended, not required | Yes |

So an `ArrowArray` can point into a decoded tile's own bytes: no copy, a struct tree per table, and a `release` that holds the tile's result until the host lets go. EXT_structural_metadata's arrays (fixed-length and variable-length) and enums, which format 0.1 doesn't have yet, map onto fixed-size lists, lists and dictionaries when a minor version adds them. **Verdict:** fits; the layouts match Arrow's today. They were chosen for this format's own use, and no rule keeps them so (decision 7.2). _Design._

## 4. What stays the runtime's own, and why

### 4.1 The decoded tile's geometry

The meshes, primitives, accessors, attribute semantics, feature ID sets, primitive restart and the float64 origin stay as the decoded tile has them (CS-1787 D; CS-1794's measurement):

- **Arrow has no mesh model.** Its types are columns; a primitive's mode, its index buffer's meaning and its attributes' semantics would all be the runtime's metadata on top, which is the decoded tile's header and tables again.
- **GeoArrow 0.2 has no triangle, TIN or polyhedral surface** (section 2.3): its polygons are rings for Simple Features, not triangulated meshes ready to draw.
- **GeoArrow's coordinates are float64.** The decoded tile's positions are float32 offsets from a float64 origin (its "Precision": a float32 offset is rounded by at most half a step, "0.25 mm for offsets under 8,192 m, 0.5 mm under 16,384 m"), ready to upload; float64 positions would double their bytes and leave the viewer to make the offsets. The source's float64 coordinates already ride along as `_SOURCE_POSITION`.
- **A decoded tile is one buffer with offsets, never addresses,** so it crosses to a worker by transfer and reads the same anywhere (its "One buffer, no addresses"). An `ArrowArray` is made of addresses and is in-process only.

### 4.2 Payloads that cross threads

Every payload that crosses to or from a worker as a buffer (the decoded tile, the channel, the tile session's tick under 10.1 A) stays a buffer with offsets. The C Data Interface can't cross a `postMessage`, and Arrow IPC would add a serialization where a typed array transfers as it is.

### 4.3 Per-tick payloads where the struct tree costs more than the payload

A per-tick payload of a few rows pays a fixed cost per crossing as Arrow: a tree of `ArrowArray` structs (five for the placement rows), their buffer lists, a walk and a check on the reader's side, and a release. Section 5.3 measures it.

### 4.4 Formats the runtime only writes for itself

The time channel (`CRTC`), the plan (CS-1136) and the GPU's storage buffers: no host reads them, and their readers' checks are format-specific.

## 5. What the crossing costs

### 5.1 The release callback across WebAssembly into JavaScript

- **Calling `release` from JavaScript.** A C function pointer in a WebAssembly module is an index into its function table. A JavaScript consumer calls it as `table.get(index)(arrayAddress)`, which needs the table exported. A Rust `cdylib` for `wasm32-unknown-unknown` doesn't export it by default; the linker's `--export-table` does (`-C link-arg=--export-table`; _checked_ by building this note's bench module both ways on 2026-12-05). The other way is an export that calls the callback for the consumer: one call into the module. The harness measures both.
- **Nobody calls it today.** arrow-js-ffi, the one library found that reads the C Data Interface from a WebAssembly memory, never calls `release` (section 2.4), so a producer's tree leaks unless the producer frees it some other way. A runtime that exported Arrow to JavaScript would ship its own reader, or document that a consumer must call `release`.
- **The consumer allocates the base struct.** A JavaScript consumer has no allocator inside the module, so the producer has to offer room (`arrow_array_room` in the harness): the letter of the rule, kept by the producer on the consumer's behalf.
- **64-bit integers.** Five of `ArrowArray`'s fields and two of `ArrowSchema`'s are `int64_t`. JavaScript reads each as two 32-bit halves (as the harness does, refusing a value past 2³² − 1) or as a `BigInt`.
- **Lifetimes are the same as today's.** A view over the module's memory is detached when the memory grows; a release must come after the last read. The decoded tile's README states both rules for its own result; nothing changes under Arrow.
- **Sizes on wasm32:** `ArrowArray` is 64 bytes (five `int64_t`, five 4-byte pointers, padded to 8), `ArrowSchema` 48. On a 64-bit native host they are 80 and 72.

### 5.2 Reader libraries and their size

- **JavaScript:** Apache Arrow JS is 51.8 kB gzipped and reads IPC, not the C Data Interface; arrow-js-ffi reads the C Data Interface into it but is pre-1.0 and never releases (section 2.4). The harness's own reader, for the types it takes (structs, fixed-size lists, three primitives) and with the checks it makes before it views memory, is about 180 lines of TypeScript, comments and blank lines aside (`bench/arrowCrossing.ts`, _checked_). A reader for every type the payloads use (adding booleans, strings and dictionaries) is not written: its size is _can't tell_.
- **Rust:** the harness's producer, written from the specification with no Arrow crate, is about 240 lines for its Arrow part, comments and blank lines aside (`cesium-runtime/crates/math/examples/arrow_crossing_wasm.rs`, _checked_). A conforming producer needs more than a tree that frees itself: the specification lets a consumer move a child array out of its parent and release it after the parent, so each array and schema in the tree needs its own private data and release callback, and the producer needs a count of its live arrays, since the buffers here are the state's columns and stay out until the last of them is released. The first version of this producer gave its children no lifetime of their own, and a moved child read the next tick's data after the parent's release; the harness now moves a child and checks it. arrow-rs would add a dependency that releases a major version up to once a quarter (section 2.4), which CS-1792's rule (battle-tested crates, pinned and reviewed) would have to review at each.
- **C and C++ hosts:** nanoarrow (two files, a few hundred kilobytes compiled) or Arrow C++, at the host's choice. The runtime adds nothing for them: its C header would declare the two structs, which the specification publishes for copying.

### 5.3 One tick's payload, measured both ways

**The harness.** `bench/arrowCrossing.html` (`npx @cesium/dyno lab arrowCrossing`; Dyno's Lab lists it as "One tick's payload as Arrow"), with its module `arrow_crossing_wasm`, a bench example in the runtime's math crate (`cesium-runtime/crates/math/examples/arrow_crossing_wasm.rs`), built with the release profile and its function table exported, never shipped or committed. It uses no Arrow library on either side.

- **The payload:** the frames graph's placement rows (section 3.4), N rows a tick (N = 1, 16, 256 and 4,096): a 4×4 float64 matrix, a u8 status and a u32 revision per row. The module writes the same values in every arm, cheap arithmetic rather than the graph's work, into columns it keeps between ticks: what differs between the arms is only how the page finds the values and gives them back.
- **The arms,** each one tick:
  - _own_: the runtime's own result, three column views (a pointer, a count and a kind each, as `cr_column`), checked and viewed in place, then released with one call (as `cr_result_release`);
  - _Arrow, release by export_: an `ArrowArray` tree (a struct of a fixed-size list of float64, a u8 child and a u32 child: five structs), walked, checked against the schema read once before timing (the shape the C Stream Interface gives), viewed in place, and released through an export that calls its release callback;
  - _Arrow, release by table_: the same, with the release callback called from the page through the module's function table;
  - _Arrow, schema each tick_: the same, with the `ArrowSchema` also exported, read and released each tick;
  - _floor_: an empty call into the module.
- **The checks a reader makes** are the same in kind on both sides before it views memory. The own result's: rows and column counts, each column's kind and count, and each column's alignment and bounds. The Arrow reader's: each `ArrowArray` and `ArrowSchema` struct is aligned, inside the memory and has a non-NULL `release`; the schema's flags allow no nulls; formats, children counts, no metadata or dictionary; each array's length, offset, null count, buffer and child counts; and each buffer's alignment and bounds. Before timing, the page reads one 4,096-row tick both ways and fails if they differ, checks that a release marks its struct released, checks that the module refuses a new Arrow tick while the last is unreleased, and moves a child array out of its parent, releases the parent, tries the next tick, and reads the moved child's own values (the next tick is refused until the moved child is released).
- **What it doesn't measure:** a native host through the C interface; another browser or machine; cross-origin isolation (the runs read `crossOriginIsolated: false`, so the page's clock is coarse and each sample is made long enough for it); building Arrow JS objects from the views (no library is used); booleans, strings and dictionaries; and the payload crossing a worker, which the C Data Interface can't (section 2.2).

**What it found.** Measurement `m-2026-12-06T02-31-07-395Z-e268`, run `2026-12-06T02-40-39-139Z-apple-metal-3` (Apple M2; Microsoft Edge, headless), through `dyno measure start lab arrowCrossing` under Dyno's default quiet bars. At its start the machine met Dyno's quiet bars (foreground CPU, background CPU and GPU). Each figure is the median of nine samples per arm, per tick, as a ratio to the own arm at the same N, which is 1.0. The spread (the range over the median) is up to 45 percent for the one-row Arrow arms and 12 percent or less for the rest:

| Rows a tick | Own | Arrow, release by export | Arrow, release by table | Arrow, schema each tick |
| --- | --- | --- | --- | --- |
| 1 | 1.0 | 2.0 | 2.7 | 15 |
| 16 | 1.0 | 2.3 | 2.4 | 12 |
| 256 | 1.0 | 1.2 | 1.3 | 3.2 |
| 4,096 | 1.0 | 1.08 | 1.1 | 1.2 |

- **The Arrow tree costs about the same amount a tick at 1 to 256 rows,** about as much as the own arm's whole one-row tick: the five arrays allocated and freed in the module (each with a lifetime of its own, as the moving-child rule requires), their walk and checks in the page, and the release. With one or 16 rows (the frames graph's usual placements, `frames-graph-in-cesium-runtime.md` section 6), that is twice the own format's tick or more; at 256 rows the work on the rows hides most of it; at 4,096 the difference, 1 to 10 percent, is inside the spread of its samples, so it is not resolvable. An earlier draft of this producer gave the children no lifetimes of their own and read 1.3 to 1.6 times at one row, which a conforming producer doesn't get: the lifetimes are part of the cost.
- **Release by the table or by an export** cost about the same at 16 rows and more; the table was a little slower in this run, and the one-row arms' spread (31 and 45 percent) doesn't tell them apart. A consumer can take either.
- **A schema each tick costs about 12 to 15 times the own arm's whole tick at one and 16 rows:** the schema's export (five more allocations), its reading in the page and its release, which this harness doesn't time apart. This is this reader's and this producer's cost, not a floor for Arrow: a producer that keeps its schema, or a reader that compares a schema's bytes rather than parsing it, would pay less. It still says a per-tick Arrow payload should keep its schema across ticks (the C Stream Interface's shape), and a consumer has to trust that it hasn't changed, or compare it.
- **The floor,** an empty call, is about a fiftieth of the own arm's one-row tick: the crossing itself is cheap, as `frames-graph-in-cesium-runtime.md` section 6.2 found.

Run `2026-12-06T02-28-49-888Z-apple-metal-3`, a `dyno lab arrowCrossing` run of the same harness under the gpu lock while other work ran (it ran under heavy load, far above any quiet bar), gave 2.4, 2.0, 1.2 and 0.99 for the export arm and 17.6, 12.6, 2.7 and 1.25 for the schema-each-tick arm: the same shape, to within about 0.4 for the export arm against the first run. Two runs agreeing is precision of the ratios, not accuracy: both ran on one machine, one browser and one build.

**What it suggests.** Per tick and in place, Arrow's C Data Interface costs the runtime's smallest payloads about twice what the runtime's own column views cost, and nothing resolvable on large ones; with a schema each tick, more than ten times. So Arrow buys no speed here: what it buys is interop for native hosts, at the cost of a second export path. That is why decision 7.1 keeps Arrow to payloads that cross once per content, and only when a native host asks: the per-tick payloads are small, and the hosts that read them (2.0's camera layer, the session's worker) gain nothing from a schema they already know.

## 6. How CS-1779's payload versioning would change

Today each payload carries a magic, a `major.minor`, and a stride per record table; a minor version adds words at the end of a record, a table, or a kind; a reader refuses another major version by name and reads a newer minor version's records by their stated stride (`crates/decoded-tile/README.md`, "Versions"; `crates/c/src/lib.rs`, "Versions are separate"; _checked_).

Under Arrow:

- **The schema replaces the strides.** A minor version that adds a field adds a named child to a struct; a reader finds the children it knows by name and ignores the rest. That is the same additive rule, carried by the schema instead of a stride.
- **The payload's own version has nowhere of its own to go.** Arrow versions its format and its libraries, not a producer's payloads. The payload's name and `major.minor` would go in the schema's metadata (for example `cesium:payload` and `cesium:version`) or in an extension type's name and metadata (`cesium.placement`), and the runtime's reader would refuse on them as it does today.
- **Unknown kinds.** The runtime refuses a kind it doesn't know (`CRTV`); Arrow's rule for an unknown extension type is to read its storage (section 3.2). Where the runtime's reader is the only reader, it keeps its rule; a generic Arrow reader would not.
- **Three outside versions to follow.** The C ABI is frozen (nothing to follow); the columnar format has added only minor versions since 1.0 (a reader must refuse a type it doesn't know, which matches the runtime's rule); GeoArrow is at 0.2 and "not yet finalized", so a payload using it would pin a GeoArrow version beside its own.
- **The exact pins stay.** Until 1.0 a host pins one runtime release (CS-1779 A); Arrow doesn't change that.

## 7. Decisions for the owner

cesium-runtime is pre-release (CS-1648), so none of these is a one-way door. The owner answered on 2026-12-05; each decision below is marked _decided_ or _deferred_, with the answer in the owner's words. The options' text is as written before the answer; the chosen option is marked.

### 7.1 Does the runtime offer its column payloads as Apache Arrow's C Data Interface?

**Decided, 2026-12-05.** The owner chose B: "B: C export, per content (Recommended)". Asked when to build it, the owner answered "When a host asks (Recommended)". The export is a proposed work item that starts only once a native host wants Arrow.

- **A. No.** The runtime keeps its own formats everywhere. Hosts that want Arrow wrap the columns themselves (decision 7.2 keeps that cheap).
- **B. An Arrow export at the C interface, for the payloads that cross once per content** (recommended; chosen): the feature-table input and the result columns (3.1) and a decoded tile's property tables (3.5), as `ArrowSchema` and `ArrowArray`, beside the runtime's own `cr_column` results. Per-tick payloads (3.2's `CRTV`, 3.3, 3.4), the geometry and every buffer that crosses a worker keep the runtime's own formats. The code that makes it is decision 7.4's. The WebAssembly module offers nothing new: 2.0 reads the own formats.
- **C. Arrow for every column payload,** in the C interface and the WebAssembly module, per tick included, with a JavaScript reader of the runtime's own.
- **D. Arrow IPC for payloads that cross a worker,** and the C Data Interface in process.

Why B: the once-per-content payloads are where a host gains most (a C++, C# or Python host reads a feature table or a property table with nanoarrow or Arrow C++ and no binding of its own), and where the struct tree's cost is smallest beside the work. Per tick, section 5.3 measures what the tree costs; across a worker the C Data Interface can't go; and IPC (D) adds a serialization where typed arrays transfer as they are. What B costs: a second export path to keep in step with the first, a test that reads each export with an outside reader (nanoarrow, in the C crate's tests), and the runtime's version carried in schema metadata (section 6).

### 7.2 Are the runtime's column payloads kept Arrow-compatible as a rule?

**Decided, 2026-12-05.** The owner chose B: "B: no rule (Recommended)". There is no Arrow-layout rule; each payload chooses the layout its use needs. Before answering, the owner said: "i could imagine other use cases needing other layouts...this arrow thing feels like we're trying to force something...what's going on here?" This note had recommended A; the answer is B, and A's text below is kept only to show what was chosen among.

- **A. Yes, as a rule for every new column payload** (recommended): validity and booleans as least-significant-bit-first bitmaps, set where present; strings as UTF-8 with `rows + 1` offsets from 0 that fit a signed 32-bit integer; lanes interleaved, as a fixed-size list's child; string columns as integer ids into one dictionary; every column on a multiple of 8 bytes. Each format's README says which Arrow type each column is. A test reads one payload of each kind through the harness's reader, or nanoarrow's, to keep the claim honest.
- **B. No rule** (chosen): each format chooses its layouts.

Why A: the payloads already follow it almost everywhere (section 3), it costs nothing to keep, and it keeps decision 7.1 cheap to change in either direction: an Arrow export over an Arrow-compatible column is a struct tree, never a copy.

### 7.3 Does any runtime payload use GeoArrow?

**Decided, 2026-12-05.** The owner chose A: "A: none now (Recommended)".

- **A. None now** (recommended; chosen). The decoded tile's geometry has no GeoArrow form (section 4.1), and the frames graph's points have no PROJJSON CRS (section 3.4). GeoArrow arrives where a source carries it: GeoParquet's native encodings are GeoArrow's, so the GeoParquet reader (CS-1787's sources) reads GeoArrow as an input, a reader's concern under CS-1792.
- **B. GeoArrow for points at the C interface:** batched transforms' points in and out as `geoarrow.point` (`xyz`, interleaved), with a `crs` where the reference frame has one.
- **C. GeoArrow for vector features at the C interface:** the source readers' features before triangulation, as GeoArrow, for hosts that draw their own vectors.

Why A: no payload of the runtime's today is Simple Features at its boundary; the decoded tile is the one tile output (CS-1787 D) and it is a mesh. B adds a pre-1.0 version to pin for a name. C is a new output, which only an outside host that draws its own vectors would ask for; none has.

### 7.4 If the runtime offers Arrow, which code makes and reads it?

**Deferred, 2026-12-05.** The owner answered "Decide when built". The export's own item decides it. Option A stays this note's recommendation for that item, not a decision.

- **A. Written from the specification** (recommended): a producer in the C crate (about 240 lines for this note's payload, section 5.2, with a lifetime of its own for every array and schema in the tree, which the specification's rule on moving child arrays requires and a first draft of the harness's producer missed), no Arrow crate; hosts use their own Arrow (nanoarrow, Arrow C++, PyArrow); 2.0 reads the own formats and needs no Arrow reader.
- **B. arrow-rs's `ffi` feature** in the runtime, with its monthly releases and quarterly major versions, reviewed under CS-1792.
- **C. B, and Apache Arrow JS with arrow-js-ffi in 2.0** for any payload 2.0 reads as Arrow (51.8 kB gzipped, and a reader that never releases).

Why A: the C Data Interface is "a very small, stable set of C definitions" (`arrowCData`, "Rationale") meant to be written without the Arrow project, and the runtime's payloads use a handful of its types. A crate that moves a major version each quarter is a review each quarter for a few hundred lines.

## 8. Follow-ups

For the main session to file. Nothing here starts now.

1. **work, proposed,** CS-1648: "The runtime's C interface exports the feature-table input, the result columns and a decoded tile's property tables as Arrow C Data Interface arrays, with a test that reads each through nanoarrow". This is the C export of decision 7.1 B. It is a proposed item and starts only when a native host asks for Arrow. It decides 7.4 itself (this note recommends A there), and it needs the C build item (CS-1457's note, section 10, item 2).
2. **work, proposed,** CS-1648: "The harness `bench/arrowCrossing.html` gains a native arm: the same tick through the C interface, read by nanoarrow". It follows item 1 and starts after it.

There is no follow-up for an Arrow-layout rule: decision 7.2 is B, no rule.

## 9. Sources

Each source was read on 2026-12-05 and is recorded, with what was read, in `handbook/src/sources.ts`:

- `arrowColumnar`: Arrow Columnar Format, version 1.5 (Apache Arrow v26.0.1 documentation).
- `arrowVersioning`: Format Versioning and Stability.
- `arrowCanonicalExtensions`: Canonical Extension Types.
- `arrowCData`: The Arrow C data interface.
- `arrowCStream`: The Arrow C stream interface.
- `arrowCDevice`: The Arrow C Device data interface.
- `geoarrow`: GeoArrow's format and extension types, version 0.2.
- `arrowJs`, `arrowJsBundle`: Apache Arrow JS, 21.2.0, and its bundle size.
- `arrowJsFfi`: arrow-js-ffi, 0.4.3.
- `nanoarrow`: nanoarrow, 0.9.0.
- `arrowRs`: arrow-rs, 60.2.0, its `ffi` module and its release schedule.

## 10. Not decided here

The owner's scope fence. This note leaves these to the items named:

- **When the C export is built** (7.1: when a native host asks), **GeoArrow** (7.3: none now) and **which code makes and reads Arrow** (7.4: the export's own item decides).
- **The C interface's names and signatures** for an Arrow export: the C build item's.
- **The GeoParquet reader's handling of GeoArrow input:** the reader's item, under CS-1792.
- **Any change to an existing payload format.** None is proposed; the formats already fit.
- **The handbook.** No tab changes until the owner agrees; the sources are recorded in `handbook/src/sources.ts` only.
