---
id: CS-1646
title: Tests are fast, hermetic and trusted under load
kind: milestone
state: planned
created: 2026-11-29
project: CS-199
outcome: "The full suite runs fast and gives the same verdict under load and in any order: no wall-clock limits, nothing quarantined for long, and merging is written down."
done_when:
  - "c1: No test asserts a wall-clock time limit. A test that bounds cost counts operations or steps, and a time budget that matters is a Dyno measurement. A test's own time limit is only a hang guard."
  - "c2: The quarantine holds only files kept there on purpose (today, dynoWorkLive): every other file in it passes under load and has left it, and the flake sweep found no new hazard that isn't fixed."
  - "c3: The suite passes in any order (Vitest's shuffled sequence), and no test reads the live repository's git or tracker state: each reads a fixture."
  - "c4: The stress lane (the whole suite, shuffled, under CPU load) runs on three nights with no failure, and its results are kept."
  - "c5: The full suite, measured in Dyno on the Mac at a train's worker cap, takes at most half of CS-1615's starting measurement."
  - "c6: The engine loop, its timers and the request path's timers read one injected clock, so tests and Lab checks that don't need real time run on stepped time."
  - "c7: The merge process (trains, replays, approvals, merge on green) and the project rules kept so far only in the chief of staff's notes are written down, and every shared test table takes per-branch fragments."
constraints: [CS-1490 c1, CS-1507 c1, CS-1508 c1, CS-1488 c1, CS-1605 c2, CS-1614 c2, CS-1506 c2, CS-1509 c2, CS-1510 c2, CS-1515 c2, CS-1528 c2, CS-1533 c2, CS-1570 c2, CS-1588 c2, CS-1589 c2, CS-1203 c2, CS-1491 c2, CS-1495 c3, CS-1492 c3, CS-1647 c3, CS-1489 c4, CS-1529 c4, CS-1666 c4, CS-1615 c5, CS-1494 c5, CS-1521 c5, CS-1629 c6, CS-1679 c6, CS-1582 c7, CS-1661 c7, CS-1519 c7, CS-1628 c7, CS-1758 c5, CS-1785 c2, CS-1751 c3, CS-1041 c3, CS-1038 c3, CS-1309 c3, CS-1365 c1, CS-1830 c2, CS-1859 c2, CS-1902 c2, CS-1903 c2, CS-1879 c1, CS-1949 c2, CS-1965 c?]
check: "integration-test node scripts/stressLane.mjs on three nights, and a Dyno measurement of the full suite against CS-1615's starting run"
---

## Done when

Drafted on 2026-12-04 for the owner's review. The clauses, the check and each constraint's clause are in the front matter.

Asked what "fast" should require, the owner chose "Half of today" (2026-12-04): the full suite, measured in Dyno on the Mac at a train's worker cap, takes at most half of CS-1615's starting measurement. That is c5.

## Check

The stress lane (`node scripts/stressLane.mjs`) runs on three nights with no failure, its records kept. A Dyno measurement of the full suite at a train's worker cap, with its run ID, is at most half of CS-1615's starting measurement, also cited by run ID. `test/quarantine.test.ts` shows the quarantine holds only the files kept on purpose.

## Notes

Filed on 2026-11-29 for the planned test-speed and reliability items that were in no milestone. The owner put it in alpha.1 ("alpha.1"), so they compete with alpha.1's features by depth; CS-1615 and CS-1629 go first on the owner's word.
