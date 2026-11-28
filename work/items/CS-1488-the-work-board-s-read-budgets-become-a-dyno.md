---
id: CS-1488
title: The work board's read budgets become a Dyno measurement, and dynoWorkBudget leaves the quarantine
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1478's report (a deterministic suite), relayed by orch-11 on 2026-11-28, under CS-1477 (the owner: testing in tiers).

CS-1478 quarantined `test/dynoWorkBudget.test.ts`, because its read budgets are wall-clock limits.

## Done when

- The work board's read budgets are measured in Dyno, cited by run ID, instead of asserted as wall-clock limits in a test.
- `dynoWorkBudget` leaves the quarantine, keeping only checks that don't depend on time.
