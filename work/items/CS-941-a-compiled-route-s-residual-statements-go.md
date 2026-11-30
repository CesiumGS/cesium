---
id: CS-941
title: A compiled route's residual statements go through the route compiler's emitters (CS-920 B)
kind: work
state: planned
created: 2026-11-22
project: CS-17
needs: [CS-54, CS-1459]
---

> **Committed by the owner (2026-11-22), through CS-920's answer B: now, not with CS-56.**

## Done when

- A compiled route's residual statements go through the route compiler's emitters (`ir/wgsl.ts` and `ir/glsl.ts`) on both WebGPU and WebGL 2. The two-language residual rules are removed.
- CS-53's reference files are regenerated, and the change in each one is explained.
- The Lab's irWgsl and irGlsl run before and after, read from their `pass` fields, and parity on tracks and heights runs with a separate checkout per side.
- CS-54's 0.1 mm corridor bound still holds on the GPU.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).
