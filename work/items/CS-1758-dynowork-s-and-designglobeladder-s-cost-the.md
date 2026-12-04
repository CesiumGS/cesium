---
id: CS-1758
title: "dynoWork's and designGlobeLadder's cost: the board's hitld and git processes and the model rebuilt per test"
kind: work
state: planned
touches: [test, bench/suite, scripts]
created: 2026-12-04
project: CS-199
needs: [CS-1615, CS-1492]
---

> **Source:** CS-1615's round 2 (2026-12-04), relayed by orch-11. Filed planned because CS-1646's c5 (the owner's bar: the full suite at half its starting time) can't be met without it: CS-1615's measured cuts left the integration project at about 0.89 of before, and its report names dynoWork as about half of integration's wall time, in one worker.

## Done when

- `test/dynoWork.test.ts` and `test/designGlobeLadder.test.ts` no longer start hitld or git processes per test, and don't rebuild the board's model per test: the processes' output and the model are built once per file, or read from fixtures (CS-1492 moves dynoWork to a fixture tracker).
- Every check they make still fails the same way on a planted fault.
- A Dyno measurement of the integration project at a train's worker cap, against CS-1615's tip, shows the change, with run IDs cited.
