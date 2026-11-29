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

## Note (2026-11-29, three more tests in the file)

Trains DD and EE and CS-413's round each failed a different test in `test/release.test.ts` under load, all passing alone: "a release record as release:version writes it > passes the record check, the changeset rule and the release workflow's push check"; "fails a record with one changeset put back (a partial consumption)"; "a push of several commits (a bundle from another machine) > skips a stale record a merged side branch carries". The whole file is in scope, and it goes into the quarantine on main under the owner's train answer A (CS-1549's note). CS-1584 is folded in here.
