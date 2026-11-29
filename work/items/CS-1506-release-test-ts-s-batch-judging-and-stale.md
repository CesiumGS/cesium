---
id: CS-1506
title: release.test.ts's batch-judging and stale-record tests pass under load
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's list of tests that failed under load in the week of 2026-11-28, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`release.test.ts` has two such tests. "judges a batch's runs of commits together, and fails a run without…" timed out at 30 s even when run alone (batch V). "skips a stale record a merged side branch carries" failed in the full suite and passed alone.

## Done when

- Both pass shuffled and under the stress lane, with no wall-clock limit beyond a generous hang guard. The slow one does less work: smaller fixtures, or a fake git.
