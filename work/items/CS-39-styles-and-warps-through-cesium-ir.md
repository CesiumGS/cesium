---
id: CS-39
title: Styles and warps through Cesium IR
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-38, CS-52, CS-54, CS-55, CS-1459]
touches: [packages/next/src/render/webgl2/**, packages/next/src/scene/styleExpression.ts]
---

Styles and warps through Cesium IR. Needs CS-38, CS-52, CS-54 and CS-55.

## Done when

Style rows, `vertical-exaggeration` and `transform-graph` within tolerance. The test that `src/webgl2/` builds no style or warp GLSL itself passes

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
