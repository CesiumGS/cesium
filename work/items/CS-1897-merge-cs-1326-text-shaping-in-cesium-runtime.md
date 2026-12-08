---
id: CS-1897
title: "Merge CS-1326: text shaping in cesium-runtime with harfrust and read-fonts"
kind: decision
state: done
created: 2026-12-05
project: CS-190
decider: owner
answer: "A: merge, audit later (Recommended)"
answered_at: 2026-12-08T00:21:29Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1326? It adds text-shaping and label-candidate jobs to cesium-runtime, parsing content-supplied font bytes with harfrust 0.16.2 and read-fonts 0.47.0 and their tree (eleven crates in the module, eight build-time macro crates, all permissively licensed). The advisory IDs in its crate review are recalled, not checked by a tool: no cargo audit has run.

Branch hitld/CS-1326-text-shaping-jobs (9564c04e9a), green in merge train SSSSS (full suite) on 2026-12-05 after an Opus review, an Opus re-review and two fix rounds: the glyph table's memory is capped (curves 2^22, labels 2^16, glyphs 2^20, packets 256 MiB; peaks about 290 and 105 MiB), its CPU time is bounded only by glyph count times read-fonts' 10^6 charstring operations with the 30 s worker watchdog as backstop (a follow-up builds the table for requested glyphs only), non-finite glyphs are undrawable, a trapped instance reloads, and tests/supply.rs holds the reviewed crate set by name and version.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge now, audit as a follow-up: The crates land; a cargo audit (or cargo deny) runs before any engine path runs a text job (the engine runs none yet).
- B. B. Hold until an audit runs: CS-1326 waits for a new audit tool; CS-1328 and CS-1327 wait with it.

Recommended: A. Merge now, audit as a follow-up. No engine path runs a text job yet, so the audit can come before the first one does, without holding the chain.

If unanswered by 2026-12-08T12:00:00Z: B. Hold until an audit runs.

## Answer

The owner, 2026-12-07: "A: merge, audit later (Recommended)". The cargo deny check (CS-1900 A) runs before any engine path runs a text job. The merge itself waits on CS-1898: the owner chose to measure the module's size before merging.
