# cesium-frames

cesium-runtime's frames crate (CS-1927), where the reference-frame graph goes (the owner's answer to CS-1924: the whole graph in the runtime, with `@cesium/frames` a thin layer over it). `docs/design/frames-graph-in-cesium-runtime.md` in Cesium 2.0's repository is its design; the workspace's README says what each part is and how each is checked.

It depends on the math crate and on no third-party crate.

- `src/scales.rs`: TT, TAI, UTC and TDB, ported from `@cesium/time`'s `Instant`.
- `src/leap_seconds.rs`: the leap-second table's one copy (`BUILT_IN`, `BUILT_IN_EXPIRES`) and the reader for IERS's `Leap_Second.dat`.
- `src/erfa/`: ports of ERFA's routines, under ERFA's license (`src/erfa/LICENSE`): TDB − TT today; IAU 2006/2000A and Earth orientation with CS-1828.
- `vectors/time.txt`: the built-in table and the time functions' vectors, written by `tests/time_vectors.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it), checked for WebAssembly by `scripts/math-vectors.mjs` (through `examples/frames_wasm.rs`) and read by 2.0's `test/runtimeTimeRecord.test.ts`.

Before 1972-01-01 the table answers 10 s, which is wrong by up to about 8.6 s (real TAI − UTC was about 1.4 s in 1961 and about 9.9 s by the end of 1971, and is undefined before 1961); `LeapSeconds::before_table` says an instant is there. Accuracy of TDB − TT is stated only over 1950 to 2050, while the record spans ±1,000 years, and SPICE's own TDB − TT differs from this crate's at about the 10-microsecond level.

A new leap second, or a new IERS Bulletin C that moves the expiry, changes `src/leap_seconds.rs` first; then rewrite the record, and 2.0's test names what `@cesium/time` must follow.
