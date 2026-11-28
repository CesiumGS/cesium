---
id: CS-1492
title: dynoWork's remaining tests that read the live tracker move to the fixture
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1478's report (a deterministic suite), relayed by orch-11 on 2026-11-28, under CS-1477 (the owner: testing in tiers).

CS-1478 moved part of `dynoWork` to a fixture. Some of its tests still read the live tracker.

## Done when

- Every `dynoWork` test reads a fixture tracker, not the live repository's hitld or git state.
- The tests pass shuffled and under the stress lane.
