---
id: CS-1778
title: How do Cesium for Unreal, Unity and Omniverse consume cesium-runtime, what reaches their shaders, and where does our own native viewer sit?
kind: decision
state: done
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

## Answer (the owner, 2026-12-04)

Part 1, how the plugins consume it: "Through Native, explore direct (Recommended)". Plugins keep calling Native, now a thin shell over the runtime. A spike measures one plugin calling the runtime's C interface directly, so dropping the shell rests on evidence.

Part 2, what reaches the shaders, in the owner's words: "i don't think we'll be passing custom shaders through the runtime to the renderers, the input styling languages will be compiled down to some IR (rust AST?) that feeds into some runtime code (with places for the renderer to provide inputs to the system, places to store vector outputs, gpu interop, whatever) and the output will be gltfs and vectors in a renderer agnostic form. only declarative styling languages will be supported. bringing content sourced shaders into automatically is too much of a security risk to the engines. they handle material shading on their own (like 2.0 wgsl input). does that answer your question?" So no generated shader code reaches the engines. Declarative styling languages compile to the runtime's own representation; the runtime takes inputs from the renderer, stores vector outputs and handles GPU interop, and hands out glTF and vectors in a renderer-agnostic form. Each engine does its own material shading. This is close to option (i), data only, and agrees with CS-1671 A (content and third-party styling is declarative only).

Part 3, our native viewer: "2.0 on native webgpu sounds right, that would support things like electron apps, or native OS binaries that used the 2.0 renderer, right? generally this project should only concern itself with 2.0 and the cesium-runtime, we'll worry about how cesium-native changes and how the plugins use it as a parallel project". So B: 2.0's engine on a native WebGPU, after a spike, with a Rust viewer on wgpu as the fallback.

Scope, from the same answer: this project concerns itself only with 2.0 and cesium-runtime. How Cesium Native changes, and how the plugins use it, is a parallel project. So part 1's spike and the integration teams' material layer and Unreal provider belong to that parallel project, not to this tracker.
