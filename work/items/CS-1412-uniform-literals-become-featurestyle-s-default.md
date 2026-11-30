---
id: CS-1412
title: Uniform literals become FeatureStyle's default, written by cesium-runtime's WGSL writer, with styleParity on the tree's evaluator
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1243, CS-1459, CS-1644]
---

> **Committed by the owner (2026-11-25), through CS-1243: "Yes, flip the default (Recommended)".** Style literals become uniforms by default, so changing a number in a style doesn't compile a new shader. CS-55 made uniform mode opt-in (`literals: "uniform"`) to keep three frozen style tests passing unchanged; this item changes those tests.

## Done when

- `FeatureStyle` and `Tileset3D` styles use uniform literals by default, written by cesium-runtime's WGSL writer; `literals: "inline"` stays only if a test or an example still needs it, named in the changeset.
- styleParity evaluates through the tree's evaluator instead of reading WGSL text as JavaScript, and styleCost expects a changed literal to compile no new module.
- The tileset Lab suite matches its baseline, cited by run ID.
- It needs F4 (cesium-runtime's 1.x styling front end) once F4 is filed.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the runtime's writer and evaluator replace the TypeScript IR path.
