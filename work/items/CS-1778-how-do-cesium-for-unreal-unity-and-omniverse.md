---
id: CS-1778
title: How do Cesium for Unreal, Unity and Omniverse consume cesium-runtime, what reaches their shaders, and where does our own native viewer sit?
kind: decision
state: planned
created: 2026-12-04
project: CS-1648
decider: owner
needs: [CS-1777]
---

## Question

For each of Cesium for Unreal, Cesium for Unity and Cesium for Omniverse, does it consume cesium-runtime through Cesium Native or directly over the C interface, and what reaches its shader system? Where does our own native viewer sit? Source: `docs/design/cesium-runtime-and-cesium-native.md` (CS-1457, on hitld/CS-1457-native-design at 597ea142a9, fact-checked: 51 outside facts). Section 6. CS-1652's c3.

## Options

Part 1, how each consumes it:

- A. Through Native, for all three.
- B. Directly over the C interface, beside Native.
- C. Directly, with no Native (only with c2's A).

Part 2, what reaches the shaders:

- (i) Data only: per-feature result columns go through each integration's metadata path to a fixed material layer, for all three.
- (ii) (i), plus naga's HLSL for vertex-rate and fragment-rate style parts in Unreal's Custom expression and Unity's Custom Function node, after a spike; Omniverse stays data only, since naga writes no MDL.
- (iii) A writer for each engine's material graph.

Part 3, our native viewer:

- A. A Rust viewer on wgpu over the runtime's crates.
- B. 2.0's TypeScript engine on a native WebGPU (Deno on wgpu, Node on Dawn, or our own host on wgpu-native), after a spike.
- C. On one of the integrations.
- D. A C++ viewer on Native with a renderer of its own.

Recommended by the note: through Native for all three (A); data first, then HLSL for Unreal and Unity after the spike ((i), then (ii)); our viewer on B, with A as the fallback if the spike fails. It asks the integration teams for a material layer that applies result columns and, in Unreal, a runtime-backed provider behind the existing Blueprint styling interface.

Context from CS-1777's answer: Native becomes a thin shell, and whether the plugins consume the runtime directly is to be explored.
