---
id: CS-1966
title: String IDs per engine, not per process
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1511]
---

> **Source:** CS-1511's review, relayed by orch-11 on 2026-12-05; moved out of CS-1511.

## Done when

- String IDs are allocated per engine, so two engines in one page don't share or exhaust one table.
- A test makes two engines and checks their IDs are independent.
