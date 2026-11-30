---
id: CS-67
title: Screen-space derivatives
kind: work
state: dropped
reason: "Dropped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): WGSL has derivatives, and naga's validator checks uniformity."
created: 2026-11-13
project: CS-10
needs: [CS-66, CS-1459]
touches: [packages/next/src/ir/**]
---

Screen-space derivatives, in the owner's order of the gaps. Needs CS-66.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. Derivatives, and the implicit texture sampling that needs them, exist only at the per-sample rate. Because a value's rate already says whether it is uniform, the checking reader can prove that derivatives and implicit sampling run only under uniform control flow. That needs no separate uniformity analysis of the kind WGSL needs.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
