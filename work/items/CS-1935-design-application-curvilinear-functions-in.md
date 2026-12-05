---
id: CS-1935
title: "Design: application curvilinear functions in cesium-runtime's one IR, a neutral front end beside restricted JS, autodiff on the tree, and which warps the GPU executor runs"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
---

> **Source:** the owner, 2026-12-05, on CS-1926 (CS-1880's decision 11.3): asked "How does this interact with the wgpu stuff that lets the runtime execute trusted gpu code? And is JavaScript still the right IR here? Anything a bit more neutral?", then chose to hold CS-1926 for this design.

## Done when

- A design note in `docs/design/` answers how application curvilinear functions (`transform-graph.md`) reach cesium-runtime's reference-frame graph (CS-1924 A) for every viewer:
  - **One IR:** whether they lower into the runtime's private style tree (`crates/style-tree`, CS-1458 A), the one IR the owner asked for on 2026-11-11 ("an IR shared by the curvilinear map functions, the 3D Tiles styling language and other styling languages"), and what the tree needs for it: forward-mode autodiff for Jacobians and Hessians, and interval or Taylor bounds for accuracy.
  - **A neutral front end:** restricted JavaScript stays one front end. Survey a language-neutral form that C, 1.x and engine-plugin hosts can author, such as `KHR_interactivity`'s math nodes (float64, exact edge-case semantics; CS-59 plans its reader as a runtime front end) or CS-1672's declarative language. Sources dated.
  - **The GPU split:** which warp work the GPU executor (CS-1910) runs, through fixed kernels per built-in kind or through the interpreter (CS-1908, CS-1911), such as anchor placement, point batches and bounds; and why per-vertex warps in draws stay fused into 2.0's own shaders (no shader code through the runtime, CS-1778).
  - **2.0's route compiler:** how its private IR (`packages/core/src/ir/`) and the runtime's tree stay in agreement, so a function evaluated on the CPU in the runtime and drawn in 2.0's shaders gives the same answer within stated tolerances.
  - **Trust:** whether an application function is trusted code or content, and what limits the runtime enforces under CS-1792.
- Options with a recommendation, and decision items for the owner, including CS-1926's restated question. The note settles none of them.

## Not decided here

The built-in curvilinear kinds as CPU edges (CS-1932) are common to every outcome and wait only on CS-1926. Nothing here changes CS-1904's, CS-1905's or CS-1778's answers.
