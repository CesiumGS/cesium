# cesium-frames

cesium-runtime's frames crate (CS-1927), where the reference-frame graph goes (the owner's answer to CS-1924: the whole graph in the runtime, with `@cesium/frames` a thin layer over it). `docs/design/frames-graph-in-cesium-runtime.md` in Cesium 2.0's repository is its design; the workspace's README says what each part is and how each is checked.

It depends on the math crate and on no third-party crate.

- `src/scales.rs`: TT, TAI, UTC and TDB, ported from `@cesium/time`'s `Instant`.
- `src/leap_seconds.rs`: the leap-second table's one copy (`BUILT_IN`, `BUILT_IN_EXPIRES`) and the reader for IERS's `Leap_Second.dat`.
- `src/erfa/`: ports of ERFA's routines, under ERFA's license (`src/erfa/LICENSE`): TDB − TT today; IAU 2006/2000A and Earth orientation with CS-1828.
- `src/ephemeris/` (CS-1928): ephemerides and the Moon's orientation, ported from `@cesium/frames`' `src/ephemeris/` (see "Ephemerides" below).
- `vectors/time.txt`: the built-in table and the time functions' vectors, written by `tests/time_vectors.rs` (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it), checked for WebAssembly by `scripts/math-vectors.mjs` (through `examples/frames_wasm.rs`) and read by 2.0's `test/runtimeTimeRecord.test.ts`.

Before 1972-01-01 the table answers 10 s, which is wrong by up to about 8.6 s (real TAI − UTC was about 1.4 s in 1961 and about 9.9 s by the end of 1971, and is undefined before 1961); `LeapSeconds::before_table` says an instant is there. Accuracy of TDB − TT is stated only over 1950 to 2050, while the record spans ±1,000 years, and SPICE's own TDB − TT differs from this crate's at about the 10-microsecond level.

A new leap second, or a new IERS Bulletin C that moves the expiry, changes `src/leap_seconds.rs` first; then rewrite the record, and 2.0's test names what `@cesium/time` must follow.

## Ephemerides

`src/ephemeris/` reads NAIF's kernels: a host's, or the default ephemeris package's (CS-1925 B: a separate optional data package per runtime release, with its own NOTICE, which the runtime will know by hash; legal confirms before it ships). No third-party crate is involved; the readers are ports of 2.0's own, so nothing here is MPL or any other copyleft code.

- `daf.rs`: the DAF container, little-endian only, ported check for check from 2.0's `parseDaf`; the comment area; and a writer.
- `spk.rs`: SPK segments of types 2 (Chebyshev), 8, 9, 12 and 13 (discrete states, read and checked; interpolating them is the trajectories' work, with the graph), and binary PCK segments of type 2.
- `chebyshev.rs`: type-2 evaluation in 2.0's order of operations, at most 64 coefficients per axis (DE440 has at most 14, the lunar PCK 10).
- `ephemeris.rs`: the Sun, the Earth-Moon barycenter, the Earth, the Moon (DE440's EMRAT), and the Moon's principal-axis and mean-Earth orientation, from an SPK and a PCK. Times are TDB seconds past J2000. Every answer carries the ephemeris it came from (`Answer::ephemeris`: the label the host bound each kernel with, the kernel's internal name and size). An instant outside the kernels' span, or in a gap between a body's segments, is refused; nothing is extrapolated. Of several segments for one body, the last in the file is used, as SPICE takes the last loaded (`tests/hostile_kernels.rs` checks it). The planets' segments and the Moon's orientation segments must be in J2000 (NAIF frame 1); a segment for one of the bodies in another reference frame is refused.
- `excerpt.rs`: SPK and PCK excerpts (below).
- `record.rs`: the vector record, `vectors/ephemeris.txt`.

**Untrusted input (CS-1792).** Every read is checked against the file's length, the walk of the summary records visits each record at most once, and `Limits` caps the file (256 MiB by default; DE440's full SPK is about 114 MB), its segments (65,536) and its comment area (4 MiB). Each loop is bounded by the file's size or one of these, and what is copied out of the file is too: summaries that point at the same data again are refused rather than copied again (discrete states past 7/6 of the file's doubles, Chebyshev records an ephemeris or an excerpt copies past the file's; an ephemeris checks the discrete-state segments but doesn't copy them, and `Kernel::evaluate` copies one record). A file outside them is refused with a `Refusal`, which says whether 2.0 refuses the same file; besides those limits, the runtime is stricter in three places (more than 64 coefficients per axis, a type-2 segment whose first record's start isn't finite, and summaries that point at the same data again). `tests/hostile_kernels.rs` checks that, and reads 6,000 seeded mutations and every 256-byte truncation of the record's kernels, as kernels and as an ephemeris, and fails on a panic.

**What's checked.**

- `vectors/ephemeris.txt`: two kernels built here from seeded coefficients (no ephemeris data), what the readers make of them and of 39 hostile or odd variants, each segment's Chebyshev evaluation and the ephemeris at fixed instants. `tests/ephemeris_vectors.rs` writes and checks it (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it); `scripts/math-vectors.mjs` has the WebAssembly build write it too, and the two must be the same; 2.0's `test/runtimeEphemerisRecord.test.ts` checks `@cesium/frames`' readers against it: segments, refusals, Chebyshev, positions and Euler angles bit for bit, and matrix entries within 2⁻⁵⁰ (sines and cosines: pxfm here, JavaScript's `Math` there).
- `tests/store_kernels.rs`, with `FRAMES_DATA` set: the setup store's `de440s.bsp` and `moon_pa_de440_200625.bpc` read within the default limits; excerpts of 2000 to 2050 agree with them bit for bit at 2,000 seeded instants; the Earth stays 0.983 to 1.017 au from the Sun and the Moon 356,000 to 407,000 km from the Earth.
- 2.0's `test/data/runtimeEphemeris.test.ts` (`FRAMES_DATA=1 npm run test:data`), through `examples/ephemeris_probe.rs`: the store's kernels against jplephem and SPICE with 2.0's own bounds (positions within 1 mm and 10⁻⁶ m/s, the Moon's angles and matrices within 10⁻¹², from UTC end to end within 1 cm), and the excerpts against 2.0's `Ephemeris` over its packs.

These state agreement at sampled instants. The accuracy of DE440 and of the lunar orientation is JPL's to state, not this crate's.

## Writing the default package's excerpts

CS-1940 A: the default ephemeris package is SPK and binary PCK excerpts of DE440 and the lunar orientation kernel, read by these readers, with the provenance in DAF's comment area; `cesium-chebyshev-pack` files are never distributed. The writer is `src/ephemeris/excerpt.rs`, run by `examples/excerpt.rs`. It needs no NAIF tool: whether NAIF's own tools excerpt a binary PCK wasn't checked, and the writer is small (the DAF writer and the cut together are about 300 lines).

1. Take the kernels from NAIF, `de440s.bsp` and `moon_pa_de440_200625.bpc`, and check each file's SHA-256 against the one 2.0's `scripts/frameData.mjs` pins (`NAIF_SHA256`). The example writes `--source-sha256` into the provenance as given and doesn't hash the source itself, so compare the value you pass in step 3 with `NAIF_SHA256` too.
2. Choose the span in UTC (2000 to 2050 today, the packs' span) and convert its ends to TDB seconds past J2000, as 2.0's setup does (`tdbSeconds`).
3. Excerpt each kernel:

   ```text
   cargo run --release -p cesium-frames --example excerpt -- \
       --from <TDB start> --to <TDB end> \
       --body 10/0 --body 3/0 --body 301/3 \
       --source-sha256 <de440s.bsp's SHA-256> --publisher "NAIF (NASA/JPL)" \
       --span "2000-01-01T00:00:00Z to 2051-01-01T00:00:00Z (UTC)" \
       --excerpted-by "<who excerpts it>" --internal-name "DE440S EXCERPT 2000-2050" \
       de440s.bsp de440s-2000-2050.bsp
   ```

   and the same for the PCK with `--body 31008/0`. The cut is 2.0's: every type-2 segment of each body that overlaps the span, cut to the records that overlap it on the source's record boundaries, so the excerpt answers bit for bit as the source does except, possibly, at an instant within rounding of a record boundary. The comment area says it is a modified kernel under NAIF's rules, who excerpted it, from which file and hash, over which span, then holds the source's own comments.

4. Check each excerpt: it reads back and answers as the source at every record's middle (the example does both), the store test's bit-for-bit comparison passes, and an outside reader (SPICE's `brief` and `commnt`, or jplephem) reads it. The outside check hasn't been run yet; it comes with the package.
5. Record each excerpt's SHA-256: it is how the runtime knows the default.

Measured on 2026-12-05 (`tests/store_kernels.rs`): the 2000 to 2050 excerpts are 2,300,928 bytes (planets) and 603,136 bytes (the Moon's orientation), 2,904,064 in all, against 2,833,824 for 2.0's packs of the same records: the difference is DAF's records and the source's comments (59,311 bytes for `de440s.bsp`).

What isn't built here: the package itself (its NOTICE, its hosting, the hash the runtime knows it by, and legal's confirmation), and the SHA-256 the runtime would check a bound kernel against, which needs either a reviewed crate or the host's hash.
