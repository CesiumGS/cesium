---
id: CS-1901
title: "Merge CS-57: the pinned naga 30.0.2 as cesium-runtime's shader module, with CI steps"
kind: decision
state: done
created: 2026-12-05
project: CS-10
decider: owner
answer: "A: merge; first load to CS-58 (Recommended)"
answered_at: 2026-12-08T00:21:29Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-57, and close it? It makes naga 30.0.2 (already pinned in cesium-runtime by CS-1435) the runtime's shader module: a WebAssembly interface and a native program in crates/shader, its module committed with a size record (1,010,059 bytes), naga-wasm removed from the root package.json and lockfile, and the CI runtime job fetching the pinned crates and checking the shader module. Its done-when bullet for the module's first load in Dyno can't be met until a loader exists (CS-58).

Branch hitld/CS-57-naga-pinned (dbe0407fd7), green in merge train RRRRR (full suite, both runtime --check scripts) on 2026-12-05 after an Opus review: its two Important findings (a false claim that naga bounds GLSL index and buffer accesses: its GLSL writer reads only the image-load policy, and WebGL 2's own rules bound accesses; a wrong loader item, CS-1460 for CS-58) were fixed. It changes .github (the runtime job and dependabot.yml), an owner path. CS-1813 edits the same runtime job; merge CS-1813 first, and CS-57 folds its two naga steps in and drops its own fetch step.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge, close, first load to CS-58: CS-57 merges and closes; the shader module's first-load measurement moves to CS-58, which makes the first load happen, and leaves CS-1433.
- B. B. Merge, close, first load stays on CS-1433: As A, with the clause left on CS-1433, noting it waits for CS-58 and isn't an alpha.1 gate.
- C. C. Merge, keep CS-57 open: CS-57 stays open until a loader exists.
- D. D. Hold: Nothing merges; the runtime CI job stays as it is.

Recommended: A. Merge, close, first load to CS-58. The item that makes the first load happen is the one that can measure it, and it keeps CS-58's chain out of alpha.1.

If unanswered by 2026-12-08T12:00:00Z: D. Hold.

## Answer

The owner, 2026-12-07: "A: merge; first load to CS-58 (Recommended)". CS-57 merges and closes; the shader module's first-load measurement moves to CS-58 and leaves CS-1433.
