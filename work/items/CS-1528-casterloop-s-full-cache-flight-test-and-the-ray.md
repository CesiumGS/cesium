---
id: CS-1528
title: casterLoop's full-cache flight test and the ray seam's bypass detector pass under load
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-90's fifth round, relayed by orch-11 on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

Two tests timed out at 30 s at load 44 to 68: `casterLoop`'s "stops after a flight over a full cache, and the requests stop with it", and `seams`'s "the ray seam's detector flags bypasses…".

## Done when

- Each test drives its loop on a fake clock or counts ticks, or its detector does less work per case, and both pass shuffled and under the stress lane.

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep quarantined `test/casterLoop.test.ts` as a whole (about 39 tests); this item's fix takes it out of the quarantine when it passes under the stress lane.
