# @cesium/runtime-wasm

The Cesium runtime's WebAssembly module for browsers, and its job types for a worker pool. Built from the Rust workspace in the folder above (`cesium-runtime/`); not published.

- `cesium_runtime.wasm`: the module, built by `scripts/build.mjs` with the pinned toolchain. Don't edit it.
- `cesium_runtime_jobs.js`: the job types. A viewer loads it by URL into each worker, with the WebAssembly module's URL pinned in its own, as `jobTypesUrl(jobsUrl, wasmUrl)` writes it (`?cesium-runtime-wasm=<url>`); a job's payload can't name another module. Its default export runs `cesium-runtime:scale` on a payload of `{ values, factor }`: a `Float32Array` (transferred) and a number. The answer comes back in the same buffer, transferred again. The module makes its one request through the job context's `fetch`, which the host's decoder host provides, so the host's rules and credentials apply; without one, a job is refused.

Cesium 2.0 pins this package's version in `packages/core/package.json` and ships both files in `@cesium/core`'s build as assets.
