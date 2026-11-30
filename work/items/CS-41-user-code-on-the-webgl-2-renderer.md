---
id: CS-41
title: User code on the WebGL 2 renderer
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-40, CS-58, CS-61]
---

The second half of the old milestone "picks, outputs and user code": user code on the WebGL 2 renderer. Needs CS-40, the WGSL validation (CS-58) and the API surface (CS-61).

## Done when

- A validated page `CustomShader`, written by hand or by Slang in the page, draws on WebGL 2 through naga within tolerance of WebGPU.
- A refusal reads the same on both renderers.

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): user code is validated WGSL, translated by naga on WebGL 2.
