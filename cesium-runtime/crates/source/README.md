# cesium-source: the source framework

Readers the host drives (CS-1795; `docs/design/outside-sources-in-cesium-runtime.md`, section 3.3, in Cesium 2.0's repository). The runtime never fetches: a reader says which bytes it needs, and the host fetches them through its own I/O, so credentials, proxies and request windows stay the host's. Each reader writes decoded tiles (`crates/decoded-tile`), the one tile output every viewer reads.

## The four calls

Each is a pure function of its input, charged to a byte budget per job.

1. **open**: the source's options in; a step out: needs (with the reader's state so far), or the source's index at once.
2. **feed**: the state, which need was fetched, and its bytes in; the next step out, until it is ready with the index.
3. **tile**: the index and a tile's key in; the tile's needs out (none: the source has no such tile, and decode with no parts answers an empty tile). When the index has to grow first (a PMTiles leaf directory), needs and a state instead: the host fetches and feeds them as after open, until feed answers with the new index, then asks again.
4. **decode**: the index, the key and each need's bytes, in the order `tile` listed them, in; one decoded tile out.

A need is the whole of a resource, a byte range of one, or a tile of one the host expands by key (an MVT URL template). A resource is named by its index among those the host gave at open (0: the source itself); the host makes the request.

**State stays plain data.** The reader is pure over its state and index bytes, which are bytes a caller holds and passes back, so a reader checks them again as untrusted input. CS-1649's decision 10.1 is answered A (CS-1833): a stateful session in a worker may hold a source's state and index, and decode stays a pure job. The session itself is CS-1843's.

**The step** crosses to the host as a payload format of its own, version 0.2 (`src/step.rs` has its layout; 0.2 lets `tile` answer needs with a state). The WebAssembly module's job types (`wasm/cesium_runtime_jobs.js`) read it into plain objects.

## Limits

Every count a source, a state or an index states is checked against a named limit, and charged to the job's budget before anything is allocated for it (CS-1512's byte unit). `MAX_NEEDS` is 4,096 needs in one step or one tile; `MAX_STATE_BYTES` is 64 MiB for a state or an index. The decoded tile's own limits are in its README.

## Readers

Each parses untrusted bytes, so each reader states its limits, refuses past them by name, and charges what it allocates to the job's budget first. In a browser they run in the runtime's WebAssembly in a worker (CS-1792).

- **`cesium-runtime:mvt`** (`src/mvt.rs`, CS-1798): Mapbox Vector Tiles 2.1 by URL template, in Web Mercator's tiling scheme. Resource 0 is the template, which the host expands at each key; options are none, or a first and last level. A tile's bytes may be gzip'd. Each layer is a mesh (points; lines as LINE_STRIP with primitive restart; polygon rings as LINE_LOOP with primitive restart, in the tile's winding, not yet filled) and a property table, typed column by column from the values each key takes; the module's text says how. Limits: `MAX_MVT_BYTES` (64 MiB, before and after gzip), `MAX_LAYERS` (1,024), `MAX_KEYS` (65,536) and `MAX_VALUES` (2^22) per layer, `MAX_EXTENT` (2^20), geometry at most one tile's width past the tile, and the decoded tile's own.
- **`cesium-runtime:pmtiles`** (`src/pmtiles.rs`, CS-1798): PMTiles version 3 archives of MVT tiles, by byte range. Open reads the first 16 KiB (the header and the root directory); a tile behind a leaf directory first grows the index by that leaf, which the index keeps, up to `MAX_CACHED_LEAVES` (64), the oldest dropped first, but never a leaf the tile walked through. So a tile takes at most `MAX_INDEX_ROUNDS` (3) index rounds, one for each level of leaves, when the host asks again with the index each feed answers. Compression none or gzip; brotli, zstd and raster tile types are refused by name. Limits: `MAX_DIRECTORY_BYTES` (4 MiB, before and after gzip), `MAX_ENTRIES` (2^19) per directory, so the root and three levels of leaves always fit in one index, `MAX_DEPTH` (4 directories from the root to a tile), and `MAX_STATE_BYTES` for the index.
- **`cesium-runtime:test-archive`** (`src/test_archive.rs`): a small binary archive written for the framework's tests, read the way a real reader reads (a header, then a directory, by byte range; then each tile by byte range) and decoded into every part of a decoded tile. No real data comes in its format.

The protobuf and PMTiles parsing is the runtime's own (`src/protobuf.rs`, `src/pmtiles.rs`), and so is gzip's framing (`src/gzip.rs`); DEFLATE is miniz_oxide's, the one third-party crate here, taken after its security review (`reviews/source-readers.md`, which also says why prost, mvt-reader and pmtiles weren't taken).

**Tests.** `tests/mvt.rs` and `tests/pmtiles.rs` read tiles and archives written by `tests/common` from the specifications back field for field, refuse hostile ones by name, and run every truncation and thousands of seeded mutations, which must refuse or decode, never panic. `fixtures/sample.mvt` and `fixtures/sample.pmtiles` are a recorded tile and archive written by `tests/fixtures.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites them; the test fails when they're stale); they hold no provider's data. 2.0's `test/runtimeSourceReaders.test.ts` runs both readers on them on worker threads.

A new format is a module with a `Reader`, named in `reader()`, its crates' review before they're added, and its tests on recorded files with no network.
