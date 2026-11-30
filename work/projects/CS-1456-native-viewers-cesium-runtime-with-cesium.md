---
id: CS-1456
title: "Native viewers: cesium-runtime with Cesium Native and the Cesium for Unreal, Unity and Omniverse integrations"
kind: project
state: planned
created: 2026-11-25
---

## Summary

**Native viewers.** The owner, 2026-11-26: "native viewers will be a fast follow". The engine's WGSL back end is built with them in mind (CS-1455): naga writes Metal, HLSL and SPIR-V from the same WGSL, and wgpu takes naga's module directly.

Before a native viewer is built, the project sorts out how cesium-runtime relates to Cesium Native, and how Cesium for Unreal, Cesium for Unity and Cesium for Omniverse would consume it. In the owner's words: "Does cesium-runtime replace cesium-native? is cesium-native a thin shell around cesium-runtime? do cesium for unreal/unit/omniverse consume cesium-runtime natively? all to sort out."

Related:

- CS-1129: the styling runtime is a Rust workspace, with WebAssembly packages for browsers and a C interface for other engines.
- CS-1435: the workspace's crates, the private tree's (`cesium-style-tree`) among them.
- CS-806 (proposed): Cesium Native in WebAssembly, as an optional tiling host in the browser.
- CS-1455: the engine's WGSL back end.

The first item is CS-1457, the design. The viewer's own items follow from its answers.
