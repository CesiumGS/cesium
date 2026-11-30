---
id: CS-68
title: General bounded loops
kind: work
state: dropped
reason: "Merged into CS-58 (docs/design/wgsl-input.md §12). Bounded loops are a validation rule now (section 4.2, check 4)."
created: 2026-11-13
project: CS-10
needs: [CS-67, CS-1459]
touches: [packages/next/src/ir/**]
---

General bounded loops, in the owner's order of the gaps. Needs CS-67.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. PTX has no loops, only branches, which is why a hang or a barrier deadlock in divergent code can't be ruled out ahead of time. Cesium IR keeps structured control flow only: loops bounded by a constant, with an early exit, and never jumps. Conditional loops with a declared maximum and a step budget belong to data stages (CS-1345). There are no barriers or atomics in user IR; collectives are total operations (scan, reduce, sort).

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
