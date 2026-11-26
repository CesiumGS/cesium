---
id: CS-1439
title: "CesiumJS 1.x as a viewer of cesium-runtime, styling first: loading, per-feature results, shader stages, generators"
kind: work
state: planned
created: 2026-11-25
project: CS-190
needs: [CS-1342]
---

> **Committed by the owner (2026-11-25):** "for compatibility, we should think about how to make it output things that the 1.x runtime can consume (even if we have to modify 1.x, which we probably will); thinking about styling languages and the styling runtime first". `docs/design/styling-runtime.md` already treats each engine as a viewer that runs the runtime's plan on its own job system and device. This design makes CesiumJS 1.x the second such viewer, starting with styling.

## Done when

A design note, a section of `styling-runtime.md` or one it links to, says how CesiumJS 1.x consumes the runtime's output for styling:

- **Loading.** How 1.x loads the runtime's WebAssembly package and pins its version together with the IR's, and how both run on 1.x's workers.
- **Styles.** 1.x's style JSON, and the other languages the runtime accepts (MapLibre expressions, the experimental language), go through the runtime's front ends into Cesium IR and a plan, and 1.x executes the plan.
- **Per-feature results.** Per-feature columns map onto 1.x's batch-table textures, the same transport CS-1423 uses for 2.0's WebGL 2 path.
- **Shader-rate parts.** The IR emits GLSL ES 3.00 for 1.x's WebGL 2 pipeline (through naga, if CS-1438 adopts it), composed with 1.x's `CustomShader` the way CS-1132 composes them in 2.0. The note says what WebGL 1 gets, if anything.
- **Generators and labels.** 1.x uses the CPU forms (CS-1135), with output primitives turned into 1.x primitives and the runtime's label placement feeding 1.x's labels.
- **The changes 1.x needs,** listed for 1.x's own repository and its team (CS-629): what's new, what's replaced, and how 1.x's current `Cesium3DTileStyle` maps onto the runtime path without breaking existing styles.
- **What becomes a public commitment earlier,** because a second consumer depends on it: the plan format, the output layouts and the runtime's JavaScript and WebAssembly interface, each listed for CS-102.
- **A proof:** one 1.x Sandcastle example styled through the runtime, matching its 1.x look within a stated bound, measured, and a 2.0 example running the same style.

## Note (2026-11-26)

The owner chose naga as Cesium IR's only shader back end (CS-1454, CS-1455). naga writes whole programs, while 1.x splices GLSL functions into its own shader text, so this design says how 1.x consumes naga's output: by adopting whole programs, or through a small function writer of its own.
