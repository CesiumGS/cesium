# cesium-math

cesium-runtime's one math crate (the owner's answer to CS-1821: one math crate, used inside the runtime's jobs, with each viewer's own per-call math checked against it). It holds the elementary functions through pxfm (CS-1643), ellipsoids and local reference frames (CS-1825). The workspace's README says what each part is and how each is checked; `docs/design/cesium-runtime-shared-math.md` in Cesium 2.0's repository is its design.

It depends on no other crate here, and on one third-party crate, pxfm, pinned to `=0.1.30`. Any crate here may depend on it.

- `vectors/math.txt`: the elementary functions against CORE-MATH (`tests/elementary_vectors.rs`).
- `vectors/geodetic.txt`: the ellipsoid and local frames, written by `tests/geodetic_vectors.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it), and read by 2.0's `test/runtimeMathRecord.test.ts`.
- `scripts/math-vectors.mjs` (`npm run runtime:math`) runs both records through a WebAssembly build.
