---
id: CS-1433
title: cesium-runtime loads during Engine.create, measured in time-to-first-frame
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1432, CS-1324, CS-1459, CS-1208, CS-1643, CS-764]
---

> **Committed by the owner (2026-11-25), through CS-1432:** Cesium IR and the styling runtime are built into 2.0 and load during `Engine.create`.

## Done when

- `Engine.create` loads cesium-runtime's WebAssembly module, with its private tree and the MapLibre front end, at the same time as GPU device creation and pipeline compilation, compiling it while it downloads.
- The shader module stays lazy (`docs/design/wgsl-input.md`, section 4.3): a view with no page WGSL on WebGPU never fetches it.
- Dyno measures what the runtime adds to time-to-first-frame, against the commit before, cited by run ID (CS-859). The runtime's size and start time are recorded, closing `styling-runtime.md`'s open point 9.
- 2.0 imports the runtime only by package name, never by a path into its sources, so its move to its own repository (CS-1324) is a dependency change. The import-boundary test enforces it.
- The route compiler's lazy seam (`lazyIr.ts`, with `test/lazyIr.test.ts`'s rule from CS-794 and `scripts/checkBundle.mjs`'s Viewer rule) is kept or dropped, and the call is recorded either way.
- Source comments citing CS-794 are updated, including `packages/core/src/index.ts:347`, an owner path. The `it.todo` CS-55 left in `test/lazyIr.test.ts` is filled in or removed, with the reason.
- It stays in alpha.1.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the name)

Retitled: under CS-1458 and CS-1539, "Cesium IR" is no longer a public name; what loads is cesium-runtime with its private tree. CS-1459 still gives the item its disposition.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): cesium-runtime's module loads during `Engine.create`; the shader module stays lazy and is measured on its first load; the route compiler's lazy seam is kept or dropped on the record.

Needs CS-1208 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: It must import the runtime only by package name and measure the loaded module; CS-1208 pins cesium-runtime's package and retires the old format's files.

Needs CS-1643 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: It loads the runtime module with its private tree, which exists only once CS-1643 has built it.

Needs CS-764 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: It loads and compiles the wasm module during Engine.create beside device creation and pipeline compile, which is the concurrent round CS-764 restructures.

## Note (2026-12-07, the shader module's first load)

The shader module's first load left this item's done-when: it moved to CS-58, which makes the first load happen, by the owner's answer to CS-1901 (A, 2026-12-07): "A: merge; first load to CS-58 (Recommended)".
