---
id: CS-1435
title: The workspace has the private tree's crate (cesium-style-tree), each front end its own crate over it, the shader module's crate, and a layering check
kind: work
state: done
created: 2026-11-25
project: CS-10
needs: [CS-1434, CS-1324, CS-1208, CS-1459]
claimed_by: orch-11-CS-1435
---

> **Committed by the owner (2026-11-25), through CS-1434: "Yes, that layout".**

## Done when

- cesium-runtime's workspace (CS-1324) renames the `cesium-ir` crate to `cesium-style-tree`, the private tree (`docs/design/wgsl-input.md`, sections 6 and 8, and CS-1539 A). It has no `FORMAT` constant, no serialized form and no version, and no promise to move to a repository of its own.
- Each language front end is its own crate over the tree: 3D Tiles 1.x styling, MapLibre expressions, shapefile layers and MVT styles.
- The shader module is a crate of its own (section 4.3), with naga's WGSL front end, its validator and GLSL writer, and the checks.
- A check enforces the layering: no crate depends upward, and no front end depends on the runtime.
- The READMEs say the tree is private.
- The TypeScript IR (`packages/core/src/ir`) stays in `@cesium/core` as the route compiler's private IR (CS-1535 C).

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the crate becomes `cesium-style-tree`, with no promise that a `cesium-ir` moves to a repository of its own.
