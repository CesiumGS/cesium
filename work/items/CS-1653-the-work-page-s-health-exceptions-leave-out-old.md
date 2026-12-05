---
id: CS-1653
title: The Work page's Health exceptions leave out old proposals, which Proposals for you already lists, and claims an orchestrator's own executors hold
kind: work
state: done
created: 2026-11-29
project: CS-199
claimed_by: orch-11-CS-1653
---

## Done when

- The Health view (`bench/suite/workHealth.ts`, `bench/suite/views/workHealth.tsx`) no longer lists the `old-proposal` kind. Old proposals show only in the "Proposals for you" card and the Proposals view (CS-750), which already group them for the owner.
- `no-dispatch` doesn't fire for a claim whose executor the orchestrator started itself and logged as alive (its `executors.log` start without an exit), or the board reads that log, so a running item isn't an exception.
- The Work page's waiting-merges list (`unmergedScan` in `scripts/workBoard.mjs`) leaves out a branch whose work is already on main as a partial merge (its replay commit is on main and the item reads planned there), as CS-848's and CS-1152's were on 2026-11-30.
- The Release view's Exceptions count (`HEALTH_RULE`) follows the same rule.
- The board's tests (`test/dynoWork*.test.ts`, on the fixture tracker) cover both, and the view's design notes say why.

## Notes

The owner, 2026-11-29: "seems like health exceptions is overly broad, it included a bunch of proposals that need to be looked at, right? seems like those shouldn't be in there, and should be in the proposals for you section below it only." On 2026-11-29 the view showed 65 old proposals, and 9 to 10 `no-dispatch` rows that were all running or merged items started by orch-11's own scripts.

Not decided here: what counts as an old proposal, or how the owner triages them (CS-686's practice).
