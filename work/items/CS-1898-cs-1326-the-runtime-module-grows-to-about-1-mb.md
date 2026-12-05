---
id: CS-1898
title: "CS-1326: the runtime module grows to about 1 MB with the text jobs"
kind: decision
state: planned
created: 2026-12-05
project: CS-190
decider: owner
---

## Question

The text jobs grow cesium_runtime.wasm from 84,435 to 1,023,564 bytes, and each job type compiles all of it in every worker that runs it. How should the size be handled?

Branch hitld/CS-1326-text-shaping-jobs (9564c04e9a), green in merge train SSSSS (full suite) on 2026-12-05 after an Opus review, an Opus re-review and two fix rounds: the glyph table's memory is capped (curves 2^22, labels 2^16, glyphs 2^20, packets 256 MiB; peaks about 290 and 105 MiB), its CPU time is bounded only by glyph count times read-fonts' 10^6 charstring operations with the 30 s worker watchdog as backstop (a follow-up builds the table for requested glyphs only), non-finite glyphs are undrawable, a trapped instance reloads, and tests/supply.rs holds the reviewed crate set by name and version.

Rule basis: budget. Reversibility: two-way.

## Options and recommendation

- A. A. One module, as now: No build cost; about 1 MB per job type in every worker.
- B. B. The text jobs in their own module: A second build target and asset, loaded on first use; the other job types go back to about 84 KB.
- C. C. A size and start-time budget only: Dyno budgets the module; the size stays.

Recommended: B. The text jobs in their own module. Viewers that never shape text pay nothing; add C's budget for both modules before alpha.1.

If unanswered by 2026-12-08T12:00:00Z: A. One module, as now.

## Answer

Recorded in the front matter once answered.
