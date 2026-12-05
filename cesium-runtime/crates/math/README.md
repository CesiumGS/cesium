# cesium-math

cesium-runtime's one math crate (the owner's answer to CS-1821: one math crate, used inside the runtime's jobs, with each viewer's own per-call math checked against it). It holds the elementary functions through pxfm (CS-1643), ellipsoids and local reference frames (CS-1825). The workspace's README says what each part is and how each is checked; `docs/design/cesium-runtime-shared-math.md` in Cesium 2.0's repository is its design.

It depends on no other crate here, and on one third-party crate, pxfm, pinned to `=0.1.30`. Any crate here may depend on it.

- `vectors/math.txt`: the elementary functions against CORE-MATH (`tests/elementary_vectors.rs`).
- `vectors/geodetic.txt`: the ellipsoid and local frames, written by `tests/geodetic_vectors.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it), and read by 2.0's `test/runtimeMathRecord.test.ts`.
- `vectors/seeded.txt` (CS-1812): a digest for each block of 128 lines of a seeded run, 2,048 inputs for each of 40 groups (`src/seeded.rs`), written on arm64 by `tests/seeded_record.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it). That test is the one command for any architecture: `cargo test -p cesium-math --test seeded_record` on an x86_64 machine (the Windows laptop, a Linux runner) checks its native build against the arm64 record, and a difference names the group and the block's first input.
- `scripts/math-vectors.mjs` (`npm run runtime:math`) runs all three records through a WebAssembly build.
- `scripts/math-cross-build.mjs` builds the seeded run for the host, for x86_64 under Rosetta on an Apple silicon Mac (with and without SSE4.1) and for wasm32, and compares every result line by line, printing each input a build gets differently.
