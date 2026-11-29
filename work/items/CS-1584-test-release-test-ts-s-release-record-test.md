---
id: CS-1584
title: test/release.test.ts's release-record test failed once under load
kind: work
state: dropped
reason: "Folded into CS-1506, which covers the same file (release.test.ts) under load; its three failing tests are a note there (2026-11-29)."
created: 2026-11-29
project: CS-199
---

> **Planned** from train DD's full suite, relayed by orch-11 on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

"a release record as release:version writes it > passes the record check, the changeset rule and the release workflow's push check" failed once in the full suite at a load above 100, and all 76 tests in the file passed alone. It isn't quarantined unless it fails again.

## Done when

- The cause under load is found: a wall-clock wait, a time limit, a child process or the live repository's state.
- The test is hermetic to `AGENTS.md`'s rule (fixtures instead of the live repository's git or hitld state, fake timers, a fake transport where a real process isn't the thing under test), and passes shuffled and under the stress lane.
- If it fails again in a train before this lands, it is quarantined in this item's own change (`AGENTS.md`'s quarantine list and `test/quarantine.ts`).

## Note (2026-11-29, a second failure)

Train EE failed a second test in the same file under load, "fails a record with one changeset put back (a partial consumption)", which passed alone. That is two trains, so the file goes into the quarantine in this item's first commit (`AGENTS.md`'s list and `test/quarantine.ts`), and leaves it when the fix passes the stress lane.

## Note (2026-11-29, a third failure)

CS-413's report: a third test in the file failed under load, "a push of several commits (a bundle from another machine) > skips a stale record a merged side branch carries", and passed alone.
