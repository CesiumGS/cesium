---
id: CS-106
title: Functions as Cesium IR programs; closures refused
kind: work
state: planned
created: 2026-11-13
project: CS-13
needs: [CS-105, CS-53, CS-55, CS-56, CS-61, CS-1459]
---

The program forms of the reshaped functions. Needs CS-105 and Cesium IR's CS-53, CS-55, CS-56 and CS-61; closures are refused only once CS-61 lands.

## Done when

- A closure passed where the engine runs a function is refused in both thread modes, with a diagnostic naming the captured variable.
- A self-contained function is lowered by its source text and runs.

## Plan

`docs/superpowers/plans/2026-11-13-worker-facade.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
