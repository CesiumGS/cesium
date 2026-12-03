---
id: CS-1732
title: Dyno's measure status says waiting-for-lock until a run holds the benchmark lock, and running only once it measures
kind: work
state: done
created: 2026-12-02
project: CS-389
claimed_by: orch-11-CS-1732
---

## Done when

- A measurement's state reads `waiting-for-lock` from the moment it leaves the quiet wait until it holds the benchmark run lock, and `running` only once it measures (`bench/suite/commands/measure.mjs`, around where it sets `running` today).
- A test pins that two queued measurements never both read `running`.
- The `dyno` skill says that anything keyed to a run's state (a load generator, a waiter) waits for `running`.
- `dyno status` and the event log show the new state.

## Notes

From orch-11 (2026-12-02): CS-1724's noise test started a three-core stand-in load when its measurement's state became `running`. But Dyno sets `running` before the run holds the lock, and CS-1720's coldstart held it then. So the load ran for about 23 minutes (06:58 to 07:21 UTC) during CS-1720's run 2026-12-02T06-58-46-751Z-mac-apple, which was then set aside as contaminated. Dyno never ran two measurements at once; the misleading state is the bug.

Runs after the bundle, the chief of staff's call (reversible).

Not decided here: the quiet rule (CS-1721, CS-1724).
