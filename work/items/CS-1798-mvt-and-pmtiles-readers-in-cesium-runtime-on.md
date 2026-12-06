---
id: CS-1798
title: MVT and PMTiles readers in cesium-runtime, on reviewed crates, with recorded tiles and an archive
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1792]
claimed_by: orch-11-CS-1798
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 5, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- MVT tiles by URL template and PMTiles archives read into decoded tiles, on reviewed crates where good ones exist (CS-1792), running in the runtime's WebAssembly in a worker inside the trust boundary's limits.
- Tests on recorded tiles and an archive, with hostile inputs refused within stated limits.

## Security review

Recorded before the crate was added, in full in `cesium-runtime/reviews/source-readers.md`; read on 2026-12-05.

- **Taken: miniz_oxide `=0.9.1`, with adler2 2.0.1**, for the DEFLATE stream inside gzip only. Maintained (pushed 2026-11-02; 47 releases since 2017; flate2's default backend). No RustSec advisory and no GitHub security advisory names either crate. Both `#![forbid(unsafe_code)]`, with no `unsafe` line. On OSS-Fuzz with AddressSanitizer, through the same non-wrapping inflate the readers call; past inflate panics on malformed input (#19, #23, #61, #161) are fixed, and the two open ones (#201, #118) are in features and crates not used. Licenses MIT OR Zlib OR Apache-2.0 and 0BSD OR MIT OR Apache-2.0. Builds for wasm32 with the pinned toolchain; no build script, no binary. Conditions: bounded output only (`decompress_to_vec_with_limit`, the stated size checked and charged first), the gzip framing the runtime's own, `with-alloc` only, pinned exactly, run in the runtime's WebAssembly in a worker.
- **Read and not taken:** prost 0.14.6 (allocates as it decodes, so nothing can be charged first; 13 `unsafe` lines; open fuzz-found panics #1269 and #1413), mvt-reader 2.5.0 (allocations quadratic in a tile's size, unbounded string clones), pmtiles 0.28.1 (inflates with `read_to_end` and no limit; takes flate2 with zlib-rs).
- **The runtime's own code instead:** the protobuf reader, the MVT reader, the PMTiles header and directory reader, and gzip's framing, each bounded and refusing by name, with tests on hostile inputs and about 7,000 seeded mutations.
- **Adding miniz_oxide is the owner's merge** (CS-1792).
