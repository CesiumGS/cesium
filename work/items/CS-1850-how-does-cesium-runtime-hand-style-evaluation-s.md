---
id: CS-1850
title: "How does cesium-runtime hand style evaluation's GPU work to viewers without writing their shader code?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A, reframed as the styling pipeline (Recommended in session): frontends to one IR, runtime stages fed by viewer inputs each tick, per-tick shapes out, one generic GPU executor per viewer; the interface is designed next"
answered_at: 2026-12-05T07:58:59Z
answered_via: question-tool
answered_by: owner
---

## Question

Decision 1: a renderer-neutral plan with viewer hooks (A), CPU only (B), today's WGSL (C), or a fixed interpreter (D)? Source: `docs/design/renderer-agnostic-output.md` (CS-1793, on main), section 10.

## Options

- A. A versioned, renderer-neutral plan with viewer hooks and the CPU as fallback (recommended, with D as a second hook kind behind a spike). Amends CS-1458 A and CS-1539 A in part: each plan version pins its ops' meanings.
- B. CPU only, with columns and a fixed menu of stage functions.
- C. Keep today's generated WGSL.
- D. The plan as data for a fixed interpreter in each viewer.

## Answer (the owner, 2026-12-05)

In the owner's words: "the way i'm imagining this working is that a styling language (3d tiles styling language 1.1, mapbox expressions, maplibre, .lyrx, our own extended 3d tiles styling language, etc.) go into a frontend in the runtime, those are compiled to an AST or IR, and then that's fed into stages of a runtime pipeline that takes input from the viewer for things like camera distances, terrain gradients, scene time, etc. what comes out of that pipeline is then per-frame shapes for the engine to draw, either as decals on terrain, or as billboards (with configurable orientations). what needs designing is that interface representation of the styling pipeline and how it can be performantly given to the GPU in the host to drive draws and animation. this also needs to work for styling other content types declaratively (custom shaders are more dangerous and must come from trusted sources decided by the host itself, this styling languages will be attached to content and are thus untrusted, so need to be declarative only)".

Recorded, with the owner's yes ("Yes, A reframed + design"), as A reframed: the plan describes the whole styling pipeline, not only per-feature evaluation. Style languages go into frontends in cesium-runtime and compile to one IR. Runtime stages take viewer inputs each tick (camera distances, terrain gradients, scene time). Out come per-tick shapes for the engine to draw: decals on terrain, or billboards with configurable orientations. It works for every content type, declaratively; styles attached to content are untrusted and so declarative only, and custom shaders come only from trusted sources the host decides. The runtime writes no shader code. What's left to design is the pipeline's interface representation and how the host runs it fast on the GPU: CS-1853. A and D's amendment of CS-1458 A and CS-1539 A stands as stated.
