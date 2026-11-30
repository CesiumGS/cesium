---
id: CS-1170
title: A MapLibre expressions front end lowers to cesium-runtime's private expression tree
kind: work
state: planned
created: 2026-11-23
project: CS-190
needs: [CS-1169, CS-1459, CS-1643]
---

The owner's CS-1169 A: MapLibre style expressions are an experimental front end, alongside MVT vector tiles (CS-557). Under CS-1458 it lowers to cesium-runtime's private tree. This item covers expressions only. Whole style documents are CS-1171.

## Done when

- MapLibre style expressions (spec v8) over feature properties, zoom and feature state are a cesium-runtime front end, a crate of its own over the private tree (CS-1435). They are evaluated by columns on the CPU and written as WGSL by the tree's writer.
- The expressions it accepts are listed. The rest are refused at parse time with a message naming the expression, never dropped silently.
- If an expression needs something the tree lacks, that comes back as a question.
- Tests run each accepted expression against a reference result on fixture features, with no outside service.
- It is marked experimental, with the experimental line's version semantics.
- It stays in alpha.1 (CS-1536 B), and needs F3 (the tree, its evaluator and writers) once F3 is filed.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the name)

Retitled: under CS-1458 and CS-1539 the front end lives in cesium-runtime and lowers to its private tree; "Cesium IR" is no longer a public name. CS-1459 still gives the item its disposition.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): a cesium-runtime front end over the private tree. Until F3 is filed it needs CS-1435 directly, so alpha.1 reaches the tree's crate (section 12.6).
