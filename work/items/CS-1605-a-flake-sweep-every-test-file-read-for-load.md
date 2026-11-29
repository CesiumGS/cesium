---
id: CS-1605
title: "A flake sweep: every test file read for load hazards, the stress lane run twice, and everything flagged quarantined until its item fixes it"
kind: work
state: in-progress
created: 2026-11-29
project: CS-199
claimed_by: orch-11-CS-1605
---

> **Planned** by the owner on 2026-11-29: "also really seems like it'd be worth taking a pass over our whole test suite and identify tests that could flake under load and adding them to the quarantine to be fixed". On what goes into the quarantine, the owner chose "Everything the audit flags".

Every merge train on 2026-11-29 came back red on tests that failed under load and passed alone, and the nightly stress lane built by CS-1478 has never run (no records in `~/.cesium-bench/stress`). Open load items already cover some files: CS-1491, CS-1506, CS-1509, CS-1510, CS-1515, CS-1528, CS-1533, CS-1570, CS-1588, CS-1589 and CS-1203.

## Done when

- Every test file is read for load hazards: fixed-tick or wall-clock waits, time budgets, real timers without fake ones, real child processes, workers or TypeScript programs where a fake would do, heap or memory bounds, time limits near the test's loaded run time, and reads of the live repository's git or hitld state. The audit is a table in the item's report: file, hazard, evidence (file and line), and the item that fixes it.
- The stress lane (`node scripts/stressLane.mjs`) runs twice on main, shuffled under load, and its failures are added to the table.
- Every file the audit or the stress lane flags goes into the quarantine (`AGENTS.md`'s list and `test/quarantine.ts`, kept in agreement by `test/quarantine.test.ts`), in this item's change.
- Each flagged file has an item that fixes it: an existing load item where one covers it, otherwise new items grouped by hazard class, listed in the report for the main session to file. Each leaves the quarantine when its fix passes the stress lane.
- `npm test` stays green on main with the quarantine, and the report states how many files and tests leave merge gating and which hazard classes they fall in.

## Note (2026-11-29, Sonnet and tonight's stress runs)

The owner, in orch-11's session: "can sonnet do this? want to be token efficient with all of this", then through the question tool, "Sonnet, stress tonight (Recommended)". A Sonnet executor greps the test files for the known hazards, reads only the matches, and quarantines what it flags; its report lists items by hazard class. The two stress-lane runs wait for a quiet time tonight, in a later round, and never run during a train.

## The owner's answers (2026-11-29, in orch-11's session, through the question tool)

- Asked whether Sonnet could do the sweep: "can sonnet do this? want to be token efficient with all of this", then "Sonnet, stress tonight": a grep-first Sonnet audit now, and the stress lane's two runs at a quiet time tonight.
- On the six guards the audit flagged (seams, importBoundary, handbookData, packedChecks, internalMembers, dynoBin): "what are these tests testing? seems like they might be useless", then, told what each guards, "Keep guards, raise limits": they leave the quarantine and their time limits become hang guards well past a loaded run.
- The quarantine's items (the chief of staff, 2026-11-29): CS-1614 for terrainRefit, dynoWorkAgents, dynoRunLock, geometryBrep and viewOnBody; CS-1509 for measure; CS-1491 for identity; the rest keep their owners. CS-1615 covers sharing one TypeScript program across the scans.
