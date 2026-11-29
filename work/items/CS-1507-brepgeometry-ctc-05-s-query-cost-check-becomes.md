---
id: CS-1507
title: brepGeometry CTC-05's query cost check becomes a counted bound
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's list of tests that failed under load in the week of 2026-11-28, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`data/brepGeometry` CTC-05, "the cost of each query", asserts a wall-clock cost bound.

## Done when

- The bound counts work (steps, nodes visited or calls) instead of time, as CS-1490 does for other tests, and passes under the stress lane.
