---
id: CS-1623
title: "Merge CS-1606, picking step 1: one ID space on the CPU and identity for the one hit, with four shader guards"
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it, guards included: It joins the next merge train; CS-1607 (step 2) starts from it."
answered_at: 2026-11-30T03:51:17.079Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1606 into main? Picking step 1 of CS-1503's design: the slot space and a hold that covers every GPU read carrying IDs (picks, ray casts, aborted maps); identityAt replaces World.feature and labelsOfSlot, so a pick computes identity for its one hit and never hashes a whole table, which removes CS-1442's cause (its 3000-primitive test passes); first-ID ranges are reused after the hold, so the 32-bit counter no longer grows for the whole session. One plan change needs your word: the step's notes said 'no shader', but four GPU paths (in surface.slang, raycast.slang and pointCull.slang) add the first ID without checking for 0, so a draw with first ID 0 could write another draw's ID; the step adds four guards (a first ID of 0 writes no ID). The design's commitments are unchanged and Lab parity matched its base.

Its own design check ran first, against the code, as CS-1578 asks; the review found no Important and confirmed the guards cover every path that adds a first ID, with no loop changed and the one index touched clamped. Follow-ups: removing a draw now costs work in the world's live draws (unmeasured; a Dyno load-and-unload run), a test for the remove-before-forget order, CS-1475 (closes with this step), and wording. api/surface.txt is unchanged.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it, guards included: It joins the next merge train; CS-1607 (step 2) starts from it.
- B. B. Hold it: Nothing merges; CS-1442 stays open.

Recommended: A. Merge it, guards included. The guards are needed for the full-space rule, they change no commitment, and parity matched.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
