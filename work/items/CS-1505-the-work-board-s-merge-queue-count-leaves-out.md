---
id: CS-1505
title: The work board's merge-queue count leaves out items whose tracker state is dropped
kind: work
state: done
created: 2026-11-28
project: CS-199
claimed_by: orch-11-CS-1505
---

> **Planned** from the owner's merge-queue drain on 2026-11-29 ("Yes, queue work only"), relayed by orch-11.

The work board's merge-queue count comes from the hitld ledger (`foldQueue` in `scripts/workBoard.mjs`): an item is queued after a passing "verified" and gone after "merged" or "reverted". Items the owner dropped after their branch was verified, such as CS-55, CS-1407, CS-1413 and CS-1438, still count. Appending a fake "reverted" event would say their merges were undone.

## Done when

- `foldQueue` also leaves out items whose tracker state is `dropped`, and says how many it left out.
- A test: an item verified and then dropped isn't in the queue, and a merged item still leaves it.
