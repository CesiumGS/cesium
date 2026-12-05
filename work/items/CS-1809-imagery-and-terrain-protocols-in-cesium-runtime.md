---
id: CS-1809
title: "Imagery and terrain protocols in cesium-runtime: service descriptions, tile matrix arithmetic, request URLs and which imagery tiles cover a terrain tile, as plain-data jobs, measured in Dyno against 2.0's TypeScript providers"
kind: work
state: planned
created: 2026-12-04
project: CS-191
needs: [CS-1790, CS-1792, CS-1649, CS-1807, CS-1808]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 19, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- CS-1790's second stage: each service's description (WMS and WMTS capabilities, ArcGIS tile info, OGC API Tiles' tileset metadata, TileJSON, quantized-mesh layer.json), tile matrix arithmetic, request URLs, and which imagery tiles cover a terrain tile with their texture transforms, as plain-data jobs every viewer shares.
- The host does the requests, so credentials stay out of the runtime.
- Measured in Dyno against 2.0's TypeScript providers before they give way, with run IDs.
