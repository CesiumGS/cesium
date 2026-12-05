---
id: CS-1807
title: "TIFF and cloud-optimized GeoTIFF in cesium-runtime: tiles and overviews by byte ranges, DEFLATE, LZW and JPEG first, as imagery or as heights"
kind: work
state: planned
created: 2026-12-04
project: CS-191
needs: [CS-1790, CS-1792]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 15, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- TIFF and cloud-optimized GeoTIFF read by byte ranges into tiles and overviews, DEFLATE, LZW and JPEG first, as imagery or as heights (CS-1790's first stage).
- The host does the requests, so credentials stay out of the runtime.
- Tests on recorded files, with hostile inputs refused within stated limits.
