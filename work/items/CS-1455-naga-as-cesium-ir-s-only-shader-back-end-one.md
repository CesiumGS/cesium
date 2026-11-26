---
id: CS-1455
title: "naga as Cesium IR's only shader back end: one lowering into naga's IR, held to the readback tests"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1454, CS-1435, CS-57]
---

> **Committed by the owner (2026-11-26), through CS-1454: "naga only, now".** Source: CS-1438's design note and its review.

## Done when

- One lowering from Cesium IR into naga's IR, in the `cesium-ir` crate, writes WGSL and GLSL ES 3.00 through naga. Our WGSL and GLSL emitters (CS-51, CS-52) retire, once the lowering passes their readback tests plus a fragment-stage case with textures.
- **The engine's shaders:** WebGL 2 links whole modules from naga's output, with stable names for what the engine reads (uniform blocks, samplers, entry points). Clip-space adjustment is chosen for depth precision, and texture-sampler pairing is handled.
- **The cost, measured in Dyno and cited by run ID:** the WebGL 2 path's added bundle size and the per-edit compile time against the commit before. The result is reported to the owner even if it passes.
- **Answers recorded for the owner:**
  - CesiumJS 1.x (CS-1439): 1.x splices GLSL functions into its own shader text, and naga writes whole programs, so either 1.x adopts whole programs or the 1.x path gets its own small function writer.
  - WebGL 1, which naga doesn't write.
- **naga's open issues** that hit the gap list (int-vector select, bool-vector `&&` and `||`, matrix stride and offsets in uniform blocks, packing, texture clamping) are tracked, each with its workaround or upstream fix.
- **The decisions this reverses:** `core-ir.md`'s decision 4 and finding 6, and CS-57's "development and CI only", amended to say so. The transform emitters that would remain (`residual.ts`, `df64Wgsl.ts` and `compile.ts`, about 3,300 lines) are named, each with its plan.
- **naga upgrades:** a gate that runs the readback tests and the Lab parity suites.
