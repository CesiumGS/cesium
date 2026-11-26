---
id: CS-1434
title: How are Cesium IR, the styling runtime and the front ends laid out?
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-26T01:01:02.589Z
answered_via: question-tool
answered_by: owner
---

## Question

How are Cesium IR, the styling runtime and the language front ends laid out, given that the runtime moves to its own repository someday (CS-1324)?

## Options and recommendation

The owner proposed two things on 2026-11-25:

- "maybe cesium-ir is split out from cesium-runtime, too, now that i think about it, since the ir should be reusable on its own, and cesium-runtime (tiling decoder, etc.) would depend on it";
- "and will need to figure out where the styling language compilers live (inside cesium-runtime seems like a good starting point, what do you think?)".

The chief of staff proposed three layers, each depending only on the one below:

- **cesium-ir:** the format and its spec, the conformance vectors, the checking reader, the Rust reference evaluator, and the WGSL and GLSL emitters.
- **cesium-runtime:** the plan format, the styling runtime, data stages, the 3D Tiles decoders and the front ends. It depends on cesium-ir. Each front end is its own crate that depends only on cesium-ir: the 1.x styles, MapLibre expressions, the experimental language, and the Slang and WGSL shader front ends.
- **CesiumJS 2.0:** depends on both, by package name only.

The TypeScript IR code in `packages/core/src/ir` belongs with cesium-ir: a TypeScript package beside the crate, or the Rust reference compiled to WebAssembly. The bit-for-bit spike (CS-1413) informs which.

## Answer

Recorded in the front matter. The owner answered "Yes, that layout".
