---
id: CS-1686
title: Is WGSL that cesium-runtime generates from content styles validated again at run time?
kind: decision
state: done
created: 2026-11-30
project: CS-10
decider: owner
answer: "Validate it too (Recommended): Defense in depth: every generated paint and style stage passes the same checks as host WGSL, once per style and schema pair in a job, before it's linked."
answered_at: 2026-12-01T00:40:47Z
answered_via: question-tool
answered_by: owner
---

## Question

`docs/design/wgsl-input.md`, section 4.1, does not validate cesium-runtime's WGSL at run time: its writer bounds loops and clamps indices by construction, and its tests and CS-1452's fuzzing check every output. `docs/design/vector-seam.md`, section 4.4, follows it for paint. The runtime's input is fetched content's declarative styles, so a bug in the writer could let content hang the GPU.

The owner, 2026-11-30, on CS-1682: "we need to be careful about security, we already decided slang can't be the styling language, so any paint shading code we generate needs to be safe (which it should be since we generate it)."

## Options and recommendation

- A. Validate it too: every generated paint and style stage passes the same checks as host WGSL, once per style and schema pair in a job, before it's linked.
- B. Trust the writer: safe by construction, with its tests running every output through the checks.

Recommended: A, defense in depth.

## Answer

A, in the front matter. CS-58 (the validation) runs its checks on cesium-runtime's output too, and amends `wgsl-input.md` section 4.1 and `vector-seam.md` section 4.4. CS-1643 (the writer) keeps its tests and fuzzing; run-time validation is a second line, not a replacement.
