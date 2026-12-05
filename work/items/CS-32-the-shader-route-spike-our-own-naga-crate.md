---
id: CS-32
title: "The shader route spike: Slang → WGSL → naga → GLSL ES at build time for the engine's WebGL 2 entry points, with CS-57's pinned naga built natively"
kind: work
state: done
created: 2026-11-13
project: CS-9
claimed_by: orch-11-CS-32
touches: [spikes/shader-route/**]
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

## Outcome (2026-12-05)

The route compiles, links and draws for a surface, the present pass and the sky-view table on Apple Metal. The surface and present passes matched WebGPU; the sky-view table missed its preset tolerance, with the cause not shown. Results: `spikes/shader-route/README.md`. Lab runs: `2026-12-05T09-31-06-002Z-apple-metal-3` (failed the sky-view case on a page bug) and `2026-12-05T11-48-18-212Z-apple-metal-3` (the reported run, with Dyno's GPU quiet bar loosened to 45 percent).

Calls:

- Image loads are `Unchecked` on this route (reversible). naga 30.0.2's GLSL writer applies only the image-load policy, and a checked one needs `textureQueryLevels`, which GLSL ES 3.00 lacks. What bounds out-of-range accesses is WebGL 2's own rules: the specification's "Texel Fetches" section and its "Out-of-Range Array Accesses" rule. The engine doesn't clamp every image-load coordinate.
- naga is not a new dependency (reversible): CS-1435 already pins `=30.0.2` with `wgsl-in` and `glsl-out` in cesium-runtime, and every crate in the spike's lock is in cesium-runtime's lock.
