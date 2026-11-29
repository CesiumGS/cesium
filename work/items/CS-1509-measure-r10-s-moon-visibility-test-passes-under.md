---
id: CS-1509
title: "measure's Moon visibility test passes under load"
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's list of tests that failed under load in the week of 2026-11-28, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`data/measure` `R10`, "has the Moon block each visible complex within 2 minutes of 22:44…", failed in the full suite and passed alone.

## Done when

- The cause is found (a time budget, shared state or test order), the test passes shuffled and under the stress lane, and its accuracy claim is unchanged.

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep quarantined `test/measure.test.ts` as a whole: besides the Moon test, a 100 ms ceiling (line 343 when found) can fail under load. Fix it here the same way: a work count, or a ceiling ten times the loaded time.
