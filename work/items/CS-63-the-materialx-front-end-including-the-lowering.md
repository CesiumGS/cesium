---
id: CS-63
title: The MaterialX front end lowers to WGSL, with literals as uniforms, at the edge
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-50, CS-51, CS-1459]
touches: [packages/next/materialx/**]
---

The MaterialX front end, at the edge in the example's own folder: it lowers a graph to WGSL, with literals as uniforms. Needs CS-50 and CS-51.

## Done when

- MaterialX lowers to WGSL with literals as uniforms, in the example's own folder at the edge.
- A value edit stays a uniform write, and rewiring makes a new shape.
- A fixture of every stdlib node in the mapping table is checked by GPU readback against MaterialX's own definitions on sample inputs.

## Plan

`docs/design/wgsl-input.md`; `docs/superpowers/plans/2026-11-13-materialx-live-graph.md`, task 9.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): MaterialX lowers to WGSL. "No pre-IR emitter" lapses with the IR.
