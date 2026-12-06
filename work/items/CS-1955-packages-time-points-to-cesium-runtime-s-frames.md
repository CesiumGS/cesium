---
id: CS-1955
title: packages/time points to cesium-runtime's frames crate as the one copy of the leap-second table, and the handbook lists the frames crate
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1927]
---

> **Source:** CS-1927's report, relayed by orch-11 on 2026-12-05.

## Done when

- `packages/time`'s `leapTable.ts` and `leapSeconds.ts` say in comments that the frames crate holds the one copy, and how the two are kept equal.
- The handbook's architecture tab lists the frames crate among the runtime's crates.
