---
id: CS-1522
title: Merge CS-1505, the work board's merge queue leaves out dropped items
kind: decision
state: done
created: 2026-11-28
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T06:02:02.932Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1505 into main? The work board's In progress box no longer counts items the owner dropped as queued for merge (CS-55, CS-1407, CS-1413 and CS-1438 today, whose branches are kept). The board joins the ledger's queue with each item's state on main in a new unmergedScan and names what it left out. The ledger isn't written to.

Started past your pause at your word in orch-11. It changes scripts/workBoard.mjs, bench/suite/work.ts and test/dynoWork.test.ts. Its tests, on the fixture tracker, show a dropped item with a passing verified event is out of the queue and a planned one is in; turning the filter off fails them. Its Sonnet review found the board code sound (state read from main through the board's existing single git grep, no new reads per refresh, a missing item file never hidden) and one Important, a replay matter: the branch had copied the item file from main to claim it, so the replay conflicted on that file; the orchestrator took the branch's text, which is main's plus state done and claimed_by. Its Minors go to a follow-up: tests for an item with no file on main and for a dropped item with no ledger entry, and the board note's wording ('dropped on main, branch not merged'). Checked by the orchestrator on the replay (a squash onto main after CS-1478's merge).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges, and the board keeps counting the four dropped branches as queued.

Recommended: A. Merge it. Small, tested and reviewed; the board's count is wrong without it.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
