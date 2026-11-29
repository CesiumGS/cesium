---
id: CS-1534
title: "Merge CS-808, outside data through a data-resource provider: PROJ grids, the geoid, frames data, sky packs and decoders"
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T16:30:29.397Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-808 into main? Outside data (PROJ grids, the geoid, frames data, sky packs and decoder modules) comes through a data-resource provider the host can supply, with a file provider that refuses paths outside its root, name-only errors at the bridge, PROJ and frames, and decoder scope owned by the engine (EngineOptions.decoders).

Your answer A to its patch-chain question is built in one short round. Its Opus scoped check found no Important and no new Important in the round's own code. Of CS-1049's Appendix C notes for CS-808 (row 8): dataRead behaves as an inlet (its annotation lands with CS-1512) and decoder scope is engine-owned; notes 1 (providers are borrowed: proj.ts's module caches keep a host's providers alive after its engine ends) and 4 (module state as a side table: proj.ts's loaded and sources maps grow without bound) are open and go to its row-8 follow-up. Minors for that follow-up: an HTTP provider's status passes into an error reason unchecked; a Proxy passes the plain-Response check; a throwing host error can leave a worker's read unsettled; WorkerPool.destroy doesn't close data servers' reads in flight; the Linux-only /proc test hasn't run here. Checked by the orchestrator on its replay on main's tip (changed lines identical to the branch's). It joins the next merge train, which runs the train's affected tests and the always-run set.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges.

Recommended: A. Merge it. Its Importants are closed and checked; the open row-8 notes are follow-up work, not merge blockers.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
