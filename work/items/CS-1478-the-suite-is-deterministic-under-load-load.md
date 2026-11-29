---
id: CS-1478
title: "The suite is deterministic under load: load-sensitive tests quarantined and fixed, and a nightly stress lane"
kind: work
state: done
created: 2026-11-27
project: CS-199
claimed_by: orch-11-CS-1478
---

> **Committed by the owner (2026-11-28), through CS-1477:** "Yes, file it". First of CS-1477's items, since a reliable batch is what makes the tiers safe.

Every recorded full run has had at least one failure that passes alone. The repeat offenders, by count of "alone" reruns:

- `framesExplorerScenarios` (25);
- `noSceneGains` and `importBoundary` (15 each);
- `frameCatalog` (11);
- `identity` (8);
- `dynoWork` (6);
- `release` (4).

`dynoWork` reads the live repository's hitld and git state. `workerWatchdog` and `release` use real timers and threads. CS-1395, CS-928 and CS-948 are earlier cases, and close through this item or alongside it.

## Done when

- **Quarantine:** the load-sensitive files move to a quarantine project that doesn't gate merges, named in `AGENTS.md`'s quarantine list, each with an item to fix it.
- **Fixes:** each quarantined test passes deterministically, through fake clocks and timers, fake transports instead of real threads, fixtures instead of the live repository's hitld and git state, and no wall-clock budgets. Each leaves quarantine when it passes the stress lane.
- **A nightly stress lane:** the full suite, shuffled (`--sequence.shuffle`), under a CPU load generator. A new failure files an item and quarantines the test.
- **Measured:** the full suite under the stress lane passes three nights running, with each run's record kept.
