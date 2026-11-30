---
id: CS-32
title: "The shader route spike: Slang → WGSL → naga → GLSL ES at build time for the engine's WebGL 2 entry points, with CS-57's pinned naga built natively"
kind: work
state: planned
created: 2026-11-13
project: CS-9
touches: [packages/next/spikes/shader-route/**]
---

The build-time shader route for the engine's WebGL 2 entry points: Slang → WGSL → naga → GLSL ES 3.00, with the pinned naga of CS-57 built natively. Needs nothing.

## Done when

- The build-time route is confirmed or replaced: Slang to WGSL to naga to GLSL ES 3.00 for the engine's WebGL 2 entry points, with CS-57's pinned naga built natively.
- The comparison with the published naga-wasm stays, as a size record.
- The stub entry point for run-time hooks is a separate spike (F1), not this one.

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the build-time route only; the stub spike is F1.
