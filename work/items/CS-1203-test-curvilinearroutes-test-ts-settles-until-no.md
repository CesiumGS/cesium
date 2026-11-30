---
id: CS-1203
title: test/curvilinearRoutes.test.ts settles until no route is pending
kind: work
state: planned
created: 2026-11-23
project: CS-10
touches: [test/curvilinearRoutes.test.ts]
---

> **Proposal.** Source: CS-955's executor report, relayed by orch-11 (2026-11-24). Why: the test fails on the base commit under load, because a 3-tick settle races the route compiler's lazy load (then called Cesium IR's). It is one of the load-sensitive tests that make batch suites red. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The test settles until no route is pending, with a bounded wait, instead of a fixed 3 ticks.
- It passes under load, shown by a run during a batch suite.

## Note (2026-11-29, planned)

Planned under the owner's CS-1504 rule (load failures are fixed, not rerun), from train II and train JJ, relayed by orch-11. The test now fails on main itself under load: `settle()` waits three fixed 5 ms ticks for route pipelines that compile on real promises, so under load the draws aren't routed yet. Failures track the load average; a copy with a longer wait passes 7 of 7.

- `settle()` loops until `draws.routed` is 1, or no pipeline is pending, with a hang cap well past a loaded run.
- The file goes into the quarantine in this item's first commit (`AGENTS.md`'s list and `test/quarantine.ts`), since it has failed in two trains, and leaves when the fix passes the stress lane.

## Note (2026-11-29, quarantine on main)

Under the owner's train answer A (CS-1549's note), this test is quarantined on main now, by the orchestrator, rather than in this item's first commit. This item still fixes it and takes it out.
