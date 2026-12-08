---
id: CS-1898
title: "CS-1326: the runtime module grows to about 1 MB with the text jobs"
kind: decision
state: done
created: 2026-12-05
project: CS-190
decider: owner
answer: "Measure before merging"
answered_at: 2026-12-08T00:21:29Z
answered_via: question-tool
answered_by: owner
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

The owner, 2026-12-07, first asked: "why is that so big? would love for there not to be a second module; any way to cut down the size of the text support?" Offered "One module + size work (Recommended)" or "Measure before merging", the owner chose "Measure before merging". So CS-1326 holds until a breakdown of what makes up the ~1 MB is measured and the cuts are known: wasm-opt, unused read-fonts and harfrust features, code the label jobs never reach, and compiling the module once per page shared with every worker. The owner would rather not have a second module.
