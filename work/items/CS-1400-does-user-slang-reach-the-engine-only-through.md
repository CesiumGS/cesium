---
id: CS-1400
title: Does user Slang reach the engine only through Cesium IR?
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: B
answered_at: 2026-11-25T21:06:24.835Z
answered_via: main-session
answered_by: owner
---

## Question

How do graphics programmers' Slang and WGSL reach the engine? The design (`docs/design/core-ir.md`, decision 5, 2026-11-13) says WGSL is a front end into Cesium IR, not an escape hatch. But that front end (CS-58) isn't built, and today `CustomShader` links user Slang (offline through `scripts/slangShader.mjs`, or at runtime through `CustomShader.fromSlang`) and WGSL straight into the engine's shaders, bypassing the IR. Slang and WGSL that can't lower would only run in the viewer: not on the CPU, not in other viewers of the runtime, and not in a tiling pipeline.

## Options and recommendation

- A. Lower when it can, native when it must: Slang that can't lower still runs as a labeled, viewer-only stage.
- B. Keep decision 5 as written: user shader code reaches the engine only through Cesium IR, and what the IR can't yet express is refused with a diagnostic.

The chief of staff recommended A.

## Answer

The owner, 2026-11-25: "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)".

So: B, extended. User Slang and WGSL enter only through Cesium IR. The IR gains a Slang front end. The direct Slang and WGSL inputs to the engine are removed. What real user shaders need drives the IR's gap list. The engine's own Slang ("Slang inside") is unaffected.

A follow-up the same day. Asked whether a public render feature's code (CS-848) counts as "Slang inside" or a back door, the owner chose "Through IR too (Recommended)". Public render features take only IR functions and the built-in kinds, and engine-internal features keep native Slang. So CS-654's Q1 (what may go in the ground slot) is answered A: entries of the built-in kinds only.
