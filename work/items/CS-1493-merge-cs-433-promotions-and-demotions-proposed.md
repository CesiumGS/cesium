---
id: CS-1493
title: Merge CS-433, promotions and demotions proposed for the API review
kind: decision
state: done
created: 2026-11-28
project: CS-437
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; new path reaches in examples then fail the test."
answered_at: 2026-11-29T03:42:54.030Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-433 into main? test/apiMoves.test.ts records the proposed promotions and demotions for the public API review (CS-102), each with its evidence and what it breaks, and a ratchet counts the (file, name) pairs that examples import by path into package sources, failing on any new one; no export moves.

The lists went to you through the chief of staff as decisions for CS-102 (P1 to P8, D1 to D6, `R1` to `R4`). Every promotion is an addition; no move breaks an example. D3 is corrected: the declaration build strips @internal (CS-612), so test-only members don't ship. `R2` follows CS-28's plan (GpuDevice public through the GPU entry). Standing is judged by module and name, which found one hidden reach (examples/csg/tree.ts imports the B-rep kernel's own Placement). Reviews: Opus found 3 Importants (D3's false premise; red when a sibling branch merges; a ratchet that counted files and judged by name across packages), fixed in one round; a scoped Opus check found no new Important. One merge note: CS-28's round imports gpuOf by path in demo and translucency, which would push this ratchet's counts; CS-28's next pass imports it by package name instead. Work for the main session: examples import the public API by package name (127 files today, 86 in the frames explorer); CS-431's and this test could share one detector after both merge. Handbook: the API tab, written for outside readers. Changeset: empty (tests and docs). No owner paths. Checked by the orchestrator on the replay 514a5e20b6 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge. A gate round on 2026-11-28, past the owner's pause at their word, merged main and brought the bench table up to main's bench (one stale row dropped, four new reaches added); no promotion or demotion's evidence changed.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; new path reaches in examples then fail the test.
- B. B. Hold it: Nothing merges; the lists stay on the branch for CS-102.

Recommended: A. Merge it. It meets the done-when, moves no export, and its review's Importants are closed.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
