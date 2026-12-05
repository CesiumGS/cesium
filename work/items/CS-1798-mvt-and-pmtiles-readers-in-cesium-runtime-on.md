---
id: CS-1798
title: MVT and PMTiles readers in cesium-runtime, on reviewed crates, with recorded tiles and an archive
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1792]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 5, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- MVT tiles by URL template and PMTiles archives read into decoded tiles, on reviewed crates where good ones exist (CS-1792), running in the runtime's WebAssembly in a worker inside the trust boundary's limits.
- Tests on recorded tiles and an archive, with hostile inputs refused within stated limits.
