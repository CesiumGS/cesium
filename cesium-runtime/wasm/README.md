# @cesium/runtime-wasm

The Cesium runtime's WebAssembly module for browsers, and its job types for a worker pool. Built from the Rust workspace in the folder above (`cesium-runtime/`); not published.

- `cesium_runtime.wasm`: the module, built by `scripts/build.mjs` with the pinned toolchain. Don't edit it.
- `cesium_runtime_jobs.js`: the job types. A viewer loads it by URL into each worker, once per job type, with the WebAssembly module's URL and the job type pinned in its own, as `jobTypesUrl(jobsUrl, wasmUrl, job)` writes it (`?cesium-runtime-wasm=<url>&cesium-runtime-job=<type>`; without a job type, the scale job); a job's payload can't name another module or another job type. The module makes its one request through the job context's `fetch`, which the host's decoder host provides, so the host's rules and credentials apply; without one, a job is refused.
  - `cesium-runtime:scale` takes `{ values, factor }`: a `Float32Array` (transferred) and a number. The answer comes back in the same buffer, transferred again.
  - `cesium-runtime:source-open` takes `{ kind, options? }`; `source-feed` takes `{ kind, state, need, bytes }`. Each answers `{ ready: false, needs, state }` (fetch each need and feed its bytes back with the state) or `{ ready: true, index }`.
  - `cesium-runtime:source-tile` takes `{ kind, index, key: { level, x, y } }` and answers `{ needs }`.
  - `cesium-runtime:source-decode` takes `{ kind, index, key, parts }`, each need's bytes in order, and answers `{ tile }`: a decoded tile in an `ArrayBuffer`, copied out of the module once and transferred.
  - A need is `{ kind: "range", resource, start, length }`, `{ kind: "whole", resource }` or `{ kind: "tile", resource, key }`; the host makes every request. The only source kind so far is `cesium-runtime:test-archive`, written for tests.
  - `cesium-runtime:time-evaluate` takes `{ channel, tt }`: a time side channel's bytes and a time, TT seconds past J2000. It answers `{ tt, objects, available, properties }` as views over one transferred buffer: `available` a `Uint8Array` (1 or 0 per object), and each property's `name`, `kind`, `components`, `values` (a `Float64Array`, NaN in a row without a value) and `status` (a `Uint8Array`; the codes are in `../crates/time-channel/README.md`).
- `cesium_runtime_tile.js`: `readDecodedTile(buffer, byteOffset?, byteLength?)` reads a decoded tile in place, as typed arrays over `buffer` (the module's memory, or a tile a job transferred), after checking its structure; `hasValue`, `booleanAt` and `stringAt` read a property's rows. The format and its lifetime rule are in `../crates/decoded-tile/README.md`.

Cesium 2.0 pins this package's version in `packages/core/package.json` and ships the module and its job types in `@cesium/core`'s build as assets. No 2.0 source kind uses the source job types or the reader yet.
