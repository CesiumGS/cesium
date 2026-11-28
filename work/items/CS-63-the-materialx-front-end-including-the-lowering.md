---
id: CS-63
title: The MaterialX front end, including the lowering the MaterialX plan's task 9 had (no pre-IR emitter)
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-50, CS-51, CS-55, CS-1459]
touches: [packages/next/src/ir/**, packages/next/materialx/**]
---

The MaterialX front end, including the lowering the MaterialX plan's task 9 had (no pre-IR emitter). Needs CS-50, CS-51 and CS-55.

## Done when

- The spike's graph lowers and evaluates to the spike's results.
- Value, category and wiring edits behave as the spike measured: a value edit is a uniform write; category and wiring edits are new shapes.
- A fixture of every stdlib node in the mapping table evaluates against MaterialX's own definitions on sample inputs.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
