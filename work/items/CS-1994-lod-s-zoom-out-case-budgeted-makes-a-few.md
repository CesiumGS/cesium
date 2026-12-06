---
id: CS-1994
title: "lod's zoom-out case: Budgeted makes a few requests where Stepwise makes none, past the rule's slack: extra work or cache warm-up?"
kind: work
state: planned
created: 2026-12-05
project: CS-195
needs: [CS-1991]
---

> **Planned** under the owner's answer to CS-1950 on 2026-12-05, "A: merge, pin red rows (Recommended)": CS-983's Lab verdicts merge, each red row is held at today's value, and each gets its own item to close the gap. Source: orch-11's list after CS-983's replay; the values were measured on that day's Apple results and stay in Dyno's results store.

In Lab's lod suite, the zoom-out case shows the Budgeted policy making a few requests where Stepwise makes none, past the rule's slack. CS-1991 holds the row at its ceiling until this closes.

## Done when

- It is shown whether this is real extra work or a cache warm-up from the scenarios' order (for example, by running the case alone and in another order).
- Budgeted is no worse than Stepwise on any metric, or the rule's slack is set from an A/A run, recorded as a Dyno run. The row leaves CS-1991's list or its ceiling is reset, in this change.
