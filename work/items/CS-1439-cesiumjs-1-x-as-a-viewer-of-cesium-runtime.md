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

- **Loading.** How 1.x loads the runtime's WebAssembly package and pins its version, and how both run on 1.x's workers.
- **Styles.** 1.x's style JSON, and the other languages the runtime accepts (MapLibre expressions, the experimental language), go through the runtime's front ends into its private tree and a plan, and 1.x executes the plan.
- **Per-feature results.** Per-feature columns map onto 1.x's batch-table textures, the same transport CS-1423 uses for 2.0's WebGL 2 path.
- **Shader-rate parts** (dropped on 2026-12-05, see the note below: 1.x takes data only). ~~The runtime's tree writes one GLSL ES 3.00 function that 1.x splices into its own shader text (CS-1458 keeps this writer for 1.x only), composed with 1.x's `CustomShader` the way CS-1132 composes them in 2.0. The note says what WebGL 1 gets, if anything.~~
- **Generators and labels.** 1.x uses the CPU forms (CS-1135), with output primitives turned into 1.x primitives and the runtime's label placement feeding 1.x's labels.
- **The changes 1.x needs,** listed for 1.x's own repository and its team (CS-629): what's new, what's replaced, and how 1.x's current `Cesium3DTileStyle` maps onto the runtime path without breaking existing styles.
- **What becomes a public commitment earlier,** because a second consumer depends on it: the runtime's JavaScript and WebAssembly interface and its output layouts, each listed for CS-102.
- **A proof:** one 1.x Sandcastle example styled through the runtime, matching its 1.x look within a stated bound, measured, and a 2.0 example running the same style.

## Note (2026-11-26)

Through CS-1454 (answer C), our function emitters stay behind a back-end seam (CS-1455), and one of them writes a GLSL function that 1.x can splice into its own shader text, so 1.x doesn't need to take whole programs. naga sits behind the same seam for native targets.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12), reworded: the runtime's tree writes 1.x's GLSL function, and the public commitments are the runtime's JavaScript and WebAssembly interface and output layouts.

## Note (2026-12-05, no shader code)

The owner, asked whether CS-1778's answer (no shader code goes through cesium-runtime to the renderers) covers 1.x too: "Yes, 1.x too". So this item drops the GLSL writer for 1.x. 1.x takes declarative styling results as data (per-feature columns) and the decoded tiles (CS-1787), and does its own shading, like every other viewer. It is now also the prerequisite for 1.x loading the decoded tiles (CS-1791). Rescope its done-when to that before it starts.

## Note (2026-12-05, the reference-frame graph)

- 2026-12-05, from CS-1880's design (section 12.2 and section 9): once CS-1930 lands, 1.x can take its inertial-to-fixed matrices and leap seconds from cesium-runtime's graph. Offered, not asked.
