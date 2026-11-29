---
id: CS-1595
title: How does CS-1480's gate choose data tests?
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-29T18:33:54.137Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1480's Minors pass selected data tests file by file, but Vitest ORs its filters, so the per-file selection ran every data test anyway (the patch-chain guard fired). How should the gate choose data tests?

## Options and recommendation

- A. Whole test:data: any change under `packages/frames`, `packages/time` or `packages/crs`, or to a `test/data` file, runs the whole `test:data`. The per-file data selection goes, and so does "alone".
- B. Keep per-file data selection, and rework the filters.

Recommended: A.

## Answer

Recorded in the front matter once answered.

The owner, 2026-11-29, in orch-11's session through the question tool: "Whole test:data (Recommended)".
