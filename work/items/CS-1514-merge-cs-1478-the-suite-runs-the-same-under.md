---
id: CS-1514
title: "Merge CS-1478, the suite runs the same under load: a quarantine, hermetic fixes and a stress lane"
kind: decision
state: done
created: 2026-11-28
project: CS-199
decider: owner
answer: "A. A. Merge it: It heads the next merge train and merges with merge-item.sh once the train's full suite passes; CS-1479 and CS-1480 follow on top."
answered_at: 2026-11-29T04:35:23.171Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1478 into main? Load-sensitive tests become hermetic: workerWatchdog runs real threads on the pool's manual clock, identity keeps its heap bound and drops its 2 s check, dynoWork and the work board read a fixture tracker (with decisions, external items, dropped needs, stale claims and a need on a milestone), and wall-clock limits that only guard against hangs are raised. One file, test/dynoWorkBudget.test.ts, is quarantined (CS-1488), and test/dynoWorkLive.test.ts keeps the live-repository comparison, quarantined on purpose. TEST_QUARANTINE (unset, only or with) runs the quarantine apart; plain npm test runs every other file. scripts/stressLane.mjs runs the suite shuffled under a CPU load generator, waits on dyno status, and records each run; nothing schedules it.

Started and run under your testing exception ("i want to fix the testing stuff now, before the unpause"). It changes vite.config.ts's test block and AGENTS.md's Testing cadence (a Quarantine section), both owner paths the item names. Its Opus review found the quarantine sound (no file drops out of npm test silently) and two tests that checked less than before; one round fixed both, with mutations shown failing (a per-call key now fails the warm test; readyOf mutations fail the fixture oracle). The scoped check found no Important; its Minors go to CS-1480 (two AGENTS.md wording fixes and the stress lane's exit when a collect failure meets a quarantined failure) and a follow-up. The measured done-when (three nights of the stress lane) is open as CS-1489; the other follow-ups are CS-1488, CS-1490 to CS-1492. CS-1479 is stacked on this branch. Checked by the orchestrator on the replay ce8c1b210f (changed lines identical to the branch's; rebuilt as 338c23e81f after train W). It heads the next merge train, so later trains run the quarantine apart.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It heads the next merge train and merges with merge-item.sh once the train's full suite passes; CS-1479 and CS-1480 follow on top.
- B. B. Hold it: Nothing merges; CS-1479 and CS-1480 wait, and batches keep failing on load-sensitive tests.

Recommended: A. Merge it. Its review's Importants are fixed and checked, and later trains need the quarantine apart.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
