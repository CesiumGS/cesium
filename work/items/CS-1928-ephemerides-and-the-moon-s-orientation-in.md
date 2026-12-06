---
id: CS-1928
title: "Ephemerides and the Moon's orientation in cesium-runtime's frames crate: the DAF, SPK and PCK readers ported from @cesium/frames under CS-1792's rules, with the data as CS-1925 says"
kind: work
state: done
created: 2026-12-05
project: CS-1648
needs: [CS-1927, CS-1925, CS-1940]
claimed_by: orch-11-CS-1928
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- The DAF, SPK and PCK readers are ported from `@cesium/frames` into the frames crate under CS-1792's rules (reviewed crates, sandboxed, untrusted input).
- The data comes as CS-1925's answer says, and every answer names the ephemeris it used.
- The frames data tests pass against the ported readers.

## Notes

Item 2. CS-1925 was answered B on 2026-12-05: the packs come as a separate optional data package per runtime release, with its own NOTICE, known by hash as the default; a host may bind another ephemeris. Legal confirms the license reading before the package ships.

The owner, 2026-12-05, asked where the graph's build items go: "All four in alpha.1 (Recommended)". Committed to milestone CS-1786, clause c4.

It also waits on CS-1940: whether the default package is SPK and PCK excerpts, read by this item's readers, or `cesium-chebyshev-pack/1` files.

## Note (2026-12-05, ANISE)

The owner, 2026-12-05: "for the ANISE thing, let's use it and leave an outside wait item to check with legal before we'd publish a release". So this item reads ephemerides and the Moon's orientation through ANISE (DAF, SPK and binary PCK, checked against SPICE), not through a port of `@cesium/frames`' readers. Before it lands: ANISE's review under CS-1792 (pinned version, its dependencies, the wasm32 build, its size in the module, and fuzzing of the readers it exposes); hifitime, which ANISE brings, doesn't replace CS-1927's time scales, which stay the one copy. Writing CS-1940's SPK and PCK excerpts may also use ANISE. Release-gated by CS-1972 (legal's reading of MPL-2.0).

The owner, 2026-12-05, a few minutes later: "actually no, let's stay away from any MPL code". So ANISE isn't used: this item ports `@cesium/frames`' DAF, SPK and PCK readers as first planned, under CS-1792's rules (or a crate with a permissive license, if CS-1792's review finds one). No MPL-licensed code goes into the runtime.

## Result note

- `cesium-runtime/crates/frames/src/ephemeris/`: the DAF reader and a writer (`daf.rs`), SPK segments of types 2, 8, 9, 12 and 13 and binary PCK segments of type 2 (`spk.rs`), Chebyshev evaluation (`chebyshev.rs`), the Sun, the Earth-Moon barycenter, the Earth, the Moon and the Moon's principal-axis and mean-Earth orientation (`ephemeris.rs`), and SPK and PCK excerpts (`excerpt.rs`). All ported check for check and operation for operation from `@cesium/frames`, with no third-party crate (CS-1792; no MPL code).
- Untrusted input: `Limits` (256 MiB, 65,536 segments, 4 MiB of comments, 64 coefficients per axis) and `Refusal`, which says whether 2.0 refuses the same file. `tests/hostile_kernels.rs`: 6,000 seeded mutations and every 256-byte truncation, no panic.
- Every answer names its ephemeris (`Answer::ephemeris`: the host's label for each kernel, its internal name and size). Outside the span, or in a gap between a body's segments, an instant is refused.
- The record `vectors/ephemeris.txt` is built from hand-built kernels with no ephemeris data. Native and wasm32 write it the same (`scripts/math-vectors.mjs`). `test/runtimeEphemerisRecord.test.ts` checks 2.0's readers, Chebyshev and `Ephemeris` against it: bit for bit, except matrix entries within 2⁻⁵⁰.
- Data: `test/data/runtimeEphemeris.test.ts` runs `examples/ephemeris_probe.rs` on the store's `de440s.bsp` and lunar PCK, checked against jplephem and SPICE with 2.0's bounds, and its 2000 to 2050 excerpts against 2.0's packs. `tests/store_kernels.rs` (`FRAMES_DATA` set) checks the excerpts against the kernels bit for bit. Without cargo, the pinned toolchain or the workspace's crates in cargo's offline registry, the data test skips and its names say why.
- The excerpts (CS-1940): written by our own writer (`examples/excerpt.rs`), not NAIF's tools, with the provenance in the comment area. The crate's README says how. 2000 to 2050 measures 2,904,064 bytes, against 2,833,824 for the packs.
- Not here: the analytic stand-ins (they come with the graph, item 3); interpolation of the discrete-state types (trajectories); the package itself, its NOTICE, its hash and an outside reader's check of the excerpts.
