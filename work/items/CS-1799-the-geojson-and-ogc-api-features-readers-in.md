---
id: CS-1799
title: The GeoJSON and OGC API Features readers in cesium-runtime
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1796]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 7, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- GeoJSON files and OGC API Features responses read into decoded tiles, an untiled source tiled by the client tiler.
- Tests on recorded files and responses, with hostile inputs refused within stated limits.
