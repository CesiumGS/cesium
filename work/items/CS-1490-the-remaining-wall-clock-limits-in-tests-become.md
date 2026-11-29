---
id: CS-1490
title: The remaining wall-clock limits in tests become counted bounds
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1478's report (a deterministic suite), relayed by orch-11 on 2026-11-28, under CS-1477 (the owner: testing in tiers).

CS-1478 turned several wall-clock limits into hang guards, but others remain.

## Done when

- Each remaining wall-clock limit in a test either becomes a counted bound (steps, calls, iterations) or moves to a Dyno measurement.
- No test asserts on elapsed time, except as a generous guard against a hang.

## Note (2026-11-29)

Also `test/usdSubsetComposition.test.ts`, "every generated hostile file finishes within the stated ceiling": seed 9195 (arcGraph plus arcGraph) passes a 6000 ms wall-clock ceiling under load. It becomes a counted bound.
