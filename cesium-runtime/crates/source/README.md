# cesium-source: the source framework

Readers the host drives (CS-1795; `docs/design/outside-sources-in-cesium-runtime.md`, section 3.3, in Cesium 2.0's repository). The runtime never fetches: a reader says which bytes it needs, and the host fetches them through its own I/O, so credentials, proxies and request windows stay the host's. Each reader writes decoded tiles (`crates/decoded-tile`), the one tile output every viewer reads.

## The four calls

Each is a pure function of its input, charged to a byte budget per job.

1. **open**: the source's options in; a step out: needs (with the reader's state so far), or the source's index at once.
2. **feed**: the state, which need was fetched, and its bytes in; the next step out, until it is ready with the index.
3. **tile**: the index and a tile's key in; the tile's needs out.
4. **decode**: the index, the key and each need's bytes, in the order `tile` listed them, in; one decoded tile out.

A need is the whole of a resource, a byte range of one, or a tile of one the host expands by key (an MVT URL template). A resource is named by its index among those the host gave at open (0: the source itself); the host makes the request.

**State stays plain data.** The reader is pure over its state and index bytes, which are bytes a caller holds and passes back, so a reader checks them again as untrusted input. CS-1649's decision 10.1 is answered A (CS-1833): a stateful session in a worker may hold a source's state and index, and decode stays a pure job. The session itself is CS-1843's.

**The step** crosses to the host as a payload format of its own, version 0.1 (`src/step.rs` has its layout). The WebAssembly module's job types (`wasm/cesium_runtime_jobs.js`) read it into plain objects.

## Limits

Every count a source, a state or an index states is checked against a named limit, and charged to the job's budget before anything is allocated for it (CS-1512's byte unit). `MAX_NEEDS` is 4,096 needs in one step or one tile; `MAX_STATE_BYTES` is 64 MiB for a state or an index. The decoded tile's own limits are in its README.

## Readers

None of a real format yet. Each comes with its own item, after its crates' security review (CS-1792): a reader parses untrusted input, and CS-1794's review found that a shipped MVT reader needs bounds-checked command parsing, fuzzing of its own and the worker's sandbox.

The one reader here is `test_archive` (`cesium-runtime:test-archive`): a small binary archive written for the framework's tests, read the way a real reader reads (a header, then a directory, by byte range; then each tile by byte range) and decoded into every part of a decoded tile. No real data comes in its format. `tests/test_archive.rs` reads its tiles back field for field and checks the refusals; 2.0's `test/runtimeSourceFramework.test.ts` does the same from TypeScript.

A new format is a module with a `Reader`, named in `reader()`, and its tests on recorded files with no network.
