---
id: CS-57
title: Our naga crate (Rust in development and CI only)
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-1459]
---

Our naga crate (Rust in development and CI only). Needs nothing.

## Done when

- CI builds the crate from a clean checkout.
- The validation job runs on every pull request.
- The size is recorded.
- naga-wasm is removed from the spike folder's dependencies.
- No production build contains the crate's wasm, except the lazy chunk CS-58 adds; `checkBundle` guards this.

## Files

- `tools/naga/`

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-26)

Through CS-1454 (answer C), naga gains one use beyond "development and CI only": its writers for native targets, behind Cesium IR's back-end seam, in a crate loaded lazily (a cargo feature in native builds, a separate WebAssembly module in the browser). CS-1455 builds it.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
