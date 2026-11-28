---
id: CS-1474
title: Merge CS-90, the horizon occluder's walk on the apply phase's slices
kind: decision
state: done
created: 2026-11-27
project: CS-12
decider: owner
answer: "A. A. Merge it: It joins the next batch, and its Minors go to a follow-up."
answered_at: 2026-11-28T05:19:27.175Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-90 into main? The body occluder's walk (the horizon test that culls what a body hides) now runs as a sliced job in the engine's apply phase, rather than inline in a tick. A walk that throws is reported once to Engine.errors and starts again. A changed scale wakes the engine. A per-slice floor in the job system keeps the walk from starving while tiles stream. Outside the loop, the walk keeps its old 1 ms cap.

Its first review (Sonnet) found four Importants, all fixed in one round with 13 mutations killed. A scoped check of that round found no Important and four Minors, recorded for a follow-up: floors add up with no total cap (four views on a 4 ms phase can reach 8 ms), and a walk that keeps throwing restarts every tick. The new floor runs only in the slice loop, so tile decodes and one-off loads are unchanged. Lab globe on the branch matched main on all six views. Snyk's scan of its changed files found 0 issues. A new scale now arrives one tick later than before, which costs a little over-selection but no pop and no wrong culling. The handbook's architecture tab is updated.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch, and its Minors go to a follow-up.
- B. B. Hold it: Nothing merges, and the walk stays inline in the tick.

Recommended: A. Merge it. Its reviews' Importants are fixed and checked, and Lab globe is unchanged.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
