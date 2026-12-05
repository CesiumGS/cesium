---
id: CS-1801
title: "The GeoParquet reader in cesium-runtime: the footer, row-group boxes as the tile index, WKB and native encodings, in its own WebAssembly module"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1796, CS-1792]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 9, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- GeoParquet read in its own WebAssembly module, loaded on first use: the footer, row-group boxes as the tile index, WKB and native encodings, into decoded tiles.
- 2.0's geoparquet source kind is part of this item, and CS-664 closes as done by it.
- Tests on recorded files, with hostile inputs refused within stated limits.
