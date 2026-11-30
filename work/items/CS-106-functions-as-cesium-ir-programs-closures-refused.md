---
id: CS-106
title: Self-contained functions cross by their source text; closures refused
kind: work
state: planned
created: 2026-11-13
project: CS-13
needs: [CS-105, CS-1459]
---

The self-contained forms of the reshaped functions. Needs CS-105.

## Done when

- A closure passed where the engine runs a function is refused in both thread modes, with a diagnostic naming the captured variable.
- A self-contained function crosses by its source text and runs on the worker.

## Plan

`docs/superpowers/plans/2026-11-13-worker-facade.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): no IR programs; the needs on CS-53, CS-56 and CS-61 are dropped.
