---
id: CS-1671
title: Is content and third-party styling declarative only, with Slang and WGSL kept for trusted code?
kind: decision
state: done
created: 2026-11-30
project: CS-190
decider: owner
answer: A
answered_at: 2026-11-30T20:33:30.798Z
answered_via: question-tool
answered_by: owner
---

## Question

The team's feedback (relayed by the owner, 2026-11-30): a shading language such as Slang as the styling language raises too many security concerns for third parties to adopt, and pushes work onto every shading pipeline; a declarative, highly expressive language is preferred. glTF 1.0's GLSL techniques ran into the same problem, and glTF 2.0 moved to declarative PBR materials. Should styling that crosses a trust or product boundary (content, tilesets, third-party engines, exchange formats) be declarative only, with Slang and WGSL kept for trusted code: the engine's own authoring and a host application's own custom shaders (CS-1460)?

This reverses CS-1462 (Slang as the expressive styling language).

## Options and recommendation

- A. Declarative for content and third-party styling; Slang and WGSL for trusted code only. A declarative expressive language becomes a cesium-runtime front end into its private tree (CS-1458), bounded by construction and evaluated exactly on the CPU and the GPU.
- B. Declarative everywhere, host custom shaders included.
- C. Hold, and write a design brief first.

Recommended by the chief of staff: A. Shader code in content is untrusted code on the GPU (hangs, out-of-bounds reads, side channels, compiler attack surface), and every third-party renderer would need its own validator and sandbox. A declarative language is bounded, analyzable, exact on the CPU (show, filters, picks, interval culling) and maps onto each engine's own material and styling system.

## Answer

Open.
