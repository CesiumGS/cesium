---
id: CS-1510
title: internalMembers' declaration compile passes under load
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's list of tests that failed under load in the week of 2026-11-28, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`internalMembers` ("the published declarations compile with skipLibCheck off") timed out at 135 s at load 200 in CS-28's run, and passed alone.

## Done when

- The compile runs in less time or with a hang guard sized for load, or moves to the integration project (CS-1479), and passes under the stress lane.
- CS-1479's report adds: the TypeScript program over the published declarations ran past its 120 s limit at load 100 to 150.

## Note (2026-11-29, again in CS-848's round)

`test/internalMembers.test.ts`, "no published declaration carries an @internal member", took 142 s against its 120 s limit at load 100 in CS-848's round, and passed alone. (CS-1600 duplicated this item and is dropped.)

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep quarantined this item's files (source walks and TypeScript programs with limits near their loaded run time). Share one program or walk per file, and move the heavy ones to the integration project; CS-1615 (a faster full suite) takes the same direction across the suite.
