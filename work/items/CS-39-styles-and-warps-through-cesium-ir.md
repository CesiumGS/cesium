---
id: CS-39
title: "Styles and warps on WebGL 2: styles' GLSL from naga translating the runtime's WGSL, warps' from the route compiler"
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-38, CS-54, CS-1459, CS-57, CS-1641]
touches: [packages/next/src/render/webgl2/**, packages/next/src/scene/styleExpression.ts]
---

Styles and warps on WebGL 2. Needs CS-38, CS-54 and CS-57, and F1 (the stub spike) once filed.

## Done when

- Style rows, `vertical-exaggeration` and `transform-graph` within tolerance.
- Styles' GLSL comes from naga translating cesium-runtime's WGSL, and warps' from the route compiler's GLSL.
- The test that `src/webgl2/` builds no style or warp GLSL itself passes.

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the same rows and test. It needs CS-38, CS-54, CS-57 and F1, not CS-52 or CS-55.
