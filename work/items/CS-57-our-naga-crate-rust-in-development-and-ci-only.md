---
id: CS-57
title: naga at one pinned version in cesium-runtime's workspace, built natively for build-time translation and as the lazily fetched shader module
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-1459]
---

naga at one pinned version in cesium-runtime's workspace: built natively for build-time translation (CS-32), and as the shader module the engine fetches lazily (`docs/design/wgsl-input.md`, section 4.3). Not "development and CI only".

## Done when

- One naga version is pinned in cesium-runtime's workspace. It is built natively for the build-time translation of the engine's WebGL 2 entry points (CS-32), and as the shader module's WebAssembly (`docs/design/wgsl-input.md`, section 4.3).
- CI builds both from a clean checkout.
- The shader module's size is recorded, brotli, and its first load is measured in Dyno (CS-1433).
- `checkBundle` shows naga only in the shader module's own lazy module, never in the default load.
- naga-wasm leaves the development dependencies once the pinned build replaces its uses.

## Files

- cesium-runtime's workspace: the shader module's crate

## Plan

`docs/design/wgsl-input.md`, sections 4.3 and 5.

## Note (2026-11-26)

~~Through CS-1454 (answer C), naga gains one use beyond "development and CI only": its writers for native targets, behind Cesium IR's back-end seam, in a crate loaded lazily (a cargo feature in native builds, a separate WebAssembly module in the browser). CS-1455 builds it.~~ Struck on 2026-11-29: the seam takes linked WGSL, not Cesium IR (CS-1455, rescoped), and naga's native writers are a cargo feature of the shader module.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the pinned naga serves build-time translation and the lazily fetched shader module, not development and CI only.
