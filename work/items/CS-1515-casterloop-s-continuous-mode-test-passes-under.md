---
id: CS-1515
title: casterLoop's continuous-mode test passes under load
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1479's report, relayed by orch-11 on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`casterLoop`'s "doesn't stay coarse in continuous mode either" timed out at 30 s under load.

## Done when

- The test drives the engine loop on a fake clock, or counts ticks instead of waiting on wall time, and passes shuffled and under the stress lane.

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep quarantined `test/casterLoop.test.ts` as a whole (about 39 tests); this item's fix takes it out of the quarantine when it passes under the stress lane.
