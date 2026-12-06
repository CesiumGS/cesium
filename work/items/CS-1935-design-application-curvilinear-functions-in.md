---
id: CS-1935
title: "Design: application curvilinear functions as KHR_interactivity graphs in cesium-runtime's one IR: container, bounded iteration, autodiff, authoring, and which warps the GPU executor runs"
kind: work
state: done
created: 2026-12-05
project: CS-1648
claimed_by: orch-11-CS-1935
---

> **Source:** the owner, 2026-12-05, on CS-1926 (CS-1880's decision 11.3): asked "How does this interact with the wgpu stuff that lets the runtime execute trusted gpu code? And is JavaScript still the right IR here? Anything a bit more neutral?", then chose to hold CS-1926 for this design.

## Done when

- A design note in `docs/design/` answers how application curvilinear functions (`transform-graph.md`) reach cesium-runtime's reference-frame graph (CS-1924 A) for every viewer:
  - **One IR:** whether they lower into the runtime's private style tree (`crates/style-tree`, CS-1458 A), the one IR the owner asked for on 2026-11-11 ("an IR shared by the curvilinear map functions, the 3D Tiles styling language and other styling languages"), and what the tree needs for it: forward-mode autodiff for Jacobians and Hessians, and interval or Taylor bounds for accuracy.
  - **The form (decided, below):** application functions are `KHR_interactivity` math and type graphs, with variables as inputs, read by CS-59's reader brought forward. The note settles:
    - **the container:** a minimal glTF wrapper, or the graph object on its own, and how a function names its version, since the graph JSON has none;
    - **bounded iteration:** the math nodes have no loops (flow nodes are refused), so fixed unrolling or a `BENTLEY_` extension for bounded iteration;
    - **2.0's own reader:** a TypeScript reader into the route compiler's IR (`packages/core/src/ir/`), checked against the runtime's reader on shared vectors;
    - **authoring:** restricted JavaScript as sugar in 2.0 that writes a graph (narrowly bringing back the writer CS-1538 B dropped), a builder API, or tools only.
  - **The GPU split:** which warp work the GPU executor (CS-1910) runs, through fixed kernels per built-in kind or through the interpreter (CS-1908, CS-1911), such as anchor placement, point batches and bounds; and why per-vertex warps in draws stay fused into 2.0's own shaders (no shader code through the runtime, CS-1778).
  - **2.0's route compiler:** how its private IR (`packages/core/src/ir/`) and the runtime's tree stay in agreement, so a function evaluated on the CPU in the runtime and drawn in 2.0's shaders gives the same answer within stated tolerances.
  - **Trust:** whether an application function is trusted code or content, and what limits the runtime enforces under CS-1792.
- Options with a recommendation, and decision items for the owner, including CS-1926's restated question. The note settles none of them.

## Not decided here

The built-in curvilinear kinds as CPU edges (CS-1932) are common to every outcome and wait only on CS-1926. Nothing here changes CS-1904's, CS-1905's or CS-1778's answers.

## Note (2026-12-05, the form)

The owner asked: "Can we use KHR_interactivity directly instead of a JS thing that's shaped like it?" Asked whether this design takes `KHR_interactivity` graphs as the form for application functions, the owner chose "KHR is the form (Recommended)". The survey of neutral forms is dropped; the container, bounded iteration, 2.0's reader and the authoring story remain this design's.

## Note (2026-12-05, what the note settles)

The done-when says the note settles the container, bounded iteration and authoring. Under AGENTS.md's contract, two of them aren't the executor's: the container is a one-way door and a public commitment (a file format others will write, a published `BENTLEY_` name), and authoring is a public commitment (the API applications write in) and a rule change (it narrowly brings back the writer CS-1538 B dropped). So the note gives them to the owner as decisions 13.2 and 13.4, with options and a recommendation. Bounded iteration is settled in the note as a reversible call (13.3: fixed unrolling, which publishes nothing); a `BENTLEY_` iterate operation would come to the owner if it is ever asked. The trust question is decision 13.5, and CS-1926's is 13.1.

## Note (2026-12-05, KHR_interactivity for rules)

The owner, 2026-12-05, asked that `KHR_interactivity` also be weighed for rule and filter expressions: `docs/design/conditional-content-and-motion.md`, section 4.2, writes rules "in the styling language's expression grammar", which its decision 9.1 calls "a syntax no document defines". This design notes whether the same graphs, reader and lowering can carry rule conditions (with a `BENTLEY_` extension for feature properties, category sets and rates), so CS-1672 can build on it.

This note reached the item after its design note was written, so the design doesn't weigh rule conditions yet; CS-1672 takes the question up (orch-11, 2026-12-06, at the merge).
