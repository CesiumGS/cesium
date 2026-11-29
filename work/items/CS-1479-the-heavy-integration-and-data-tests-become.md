---
id: CS-1479
title: The heavy integration and data tests become their own Vitest project, and unit tests run without per-file isolation
kind: work
state: done
created: 2026-11-27
project: CS-199
claimed_by: orch-11-CS-1479
---

> **Committed by the owner (2026-11-28), through CS-1477:** "Yes, file it".

A few files dominate the suite's time. Run alone, `frameCatalog` takes about 185 s for 3 tests and `release` 86 s; `casterLoop` and `framesExplorerScenarios` take about 45 s each. Vitest reports 473 workers, at about 287 ms of startup each, and at least 19 s saved with `isolate: false`.

## Done when

- **Two Vitest projects:** `unit` (hermetic, fast) and `integration` (the heavy and data-backed files). `npm test` runs both. The affected-tests gate and executors' iterations run `unit` and the affected integration files only.
- **`isolate: false`** for the `unit` project, where its tests allow it. Any file that needs isolation keeps it, with its reason.
- **`frameCatalog`:** why it takes about 3 minutes is found. What it rebuilds is cached by its inputs' hash, or the test is cut to what it checks.
- **Measured through Dyno and cited by run ID:** the `unit` project's wall time and the full suite's, before and after, on a quiet machine.
