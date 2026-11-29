---
id: CS-1526
title: Merge CS-87, content decode with priorities and cancellation, onto Jobs
kind: decision
state: done
created: 2026-11-29
project: CS-12
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T16:11:44.482Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-87 into main? Tile content decodes run as jobs with priorities and cancellation: each request holds exactly one slot until it settles, a decode the tileset no longer wants is canceled, and the apply phase runs at the start of a tick so an arrival uploads on the next tick with one wake.

Its review's Importants were fixed in one round (the priority claim reworded; the arrival delay fixed with a loop-driven test; the item's fourth done-when moved to CS-1437, which you approved, and marked as moved). Lab tileset, lod and selection are identical at its head and main's tip (three lod runs a side, geomean 1.003). Its Dyno settle-time measurement was queued but never ran: it waited for a quiet machine during the merge queue and was canceled so it wouldn't hold other sessions' gpu steps; it can run on a quiet machine after the merge, and the Lab runs stand in. A scoped check found no Important. Checked by the orchestrator on its replay on main's tip (changed lines identical to the branch's). It joins the next merge train, which runs the train's affected tests and the always-run set.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges.

Recommended: A. Merge it. Its review's Importants are fixed and checked, and Lab is unchanged.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
