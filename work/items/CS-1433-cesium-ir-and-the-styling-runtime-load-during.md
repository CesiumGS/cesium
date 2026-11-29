---
id: CS-1433
title: cesium-runtime loads during Engine.create, measured in time-to-first-frame
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1432, CS-1324, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1432:** Cesium IR and the styling runtime are built into 2.0 and load during `Engine.create`.

## Done when

- `Engine.create` loads Cesium IR and the styling runtime's WebAssembly at the same time as GPU device creation and pipeline compilation, compiling the WebAssembly while it downloads. When it resolves, every IR user is synchronous.
- `test/lazyIr.test.ts`'s rule (CS-794: a view with no style loads no IR) is replaced by a test that IR and the runtime load concurrently during `Engine.create`.
- Dyno measures what IR and the runtime add to time-to-first-frame, against the commit before, cited by run ID (CS-859). The runtime's size and start time are recorded, closing `styling-runtime.md`'s open point 9.
- 2.0 imports the runtime only by package name, never by a path into its sources, so its move to its own repository (CS-1324) is a dependency change. The import-boundary test enforces it.
- `scripts/checkBundle.mjs`'s rule for a Viewer page (no `src/ir` in what the page loads, with IR core in a chunk of its own) changes to match: IR loads during `Engine.create`.
- The `lazyIr.ts` seam (`irPasses()` and `loadIr()`, with "IR not loaded yet" paths in queries, the world's routes and the function maps) is kept only if it still earns its place, and the call is recorded either way.
- Source comments citing CS-794 are updated, including `packages/core/src/index.ts:347`, an owner path. The `it.todo` CS-55 left in `test/lazyIr.test.ts` for the `Engine.create` assertion is filled in.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the name)

Retitled: under CS-1458 and CS-1539, "Cesium IR" is no longer a public name; what loads is cesium-runtime with its private tree. CS-1459 still gives the item its disposition.
