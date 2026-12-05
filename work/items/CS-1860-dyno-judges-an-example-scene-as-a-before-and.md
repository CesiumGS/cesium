---
id: CS-1860
title: Dyno judges an example scene as a before-and-after pair in one run, with the run's own plan
kind: work
state: planned
created: 2026-12-05
project: CS-389
needs: [CS-1856]
---

> **Source:** CS-1856 (the owner, 2026-12-05: "A: before-and-after only").

## Done when

- An example scene (group D) measured as a pair in one run, two engines or two commits interleaved, gets a verdict from the run's own plan: its primary metric and guardrails, with tracked uncertainty.
- Example scenes never get budgets or history alerts.
- `headlineRuns` and the suite's "measured, not judged" note change to match, and a test covers a paired run's verdict and an unpaired run's absence of one.
