---
id: CS-1589
title: test/usdSubsetComposition.test.ts's hostile-input ceiling holds under load
kind: work
state: planned
created: 2026-11-29
project: CS-199
---

> **Planned** from trains EE and FF, relayed by orch-11 on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`test/usdSubsetComposition.test.ts`, "hostile inputs stay bounded > every generated hostile file finishes within the stated ceiling", failed under load (80 to 100) in two trains in a row, and passed alone each time. Its ceiling reads like a wall-clock bound; a step, byte or iteration ceiling holds under load where a time doesn't.

## Done when

- It goes into the quarantine in this item's first commit (`AGENTS.md`'s quarantine list and `test/quarantine.ts`), since it has failed in two trains.
- The cause under load is found, and the test is made hermetic to `AGENTS.md`'s rule (no wall-clock waits or time budgets, fixtures instead of live state).
- It passes shuffled and under the stress lane, and leaves the quarantine in the same change.

## Note (2026-11-29, quarantine on main)

Under the owner's train answer A (CS-1549's note), this test is quarantined on main now, by the orchestrator, rather than in this item's first commit. This item still fixes it and takes it out.
