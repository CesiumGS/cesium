---
id: CS-66
title: Matrices
kind: work
state: dropped
reason: "Dropped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): WGSL has matrices; matrix uniforms are CS-372's."
created: 2026-11-13
project: CS-10
needs: [CS-65, CS-1459]
touches: [packages/next/src/ir/**]
---

Matrices, in the owner's order of the gaps. Needs CS-65.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
