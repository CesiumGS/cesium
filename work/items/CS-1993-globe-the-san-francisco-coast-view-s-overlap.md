---
id: CS-1993
title: "globe: the San Francisco coast view's overlap with 1.x is under 0.99 (about 0.82): terrain, imagery or selection?"
kind: work
state: planned
created: 2026-12-05
project: CS-195
needs: [CS-1991]
---

> **Planned** under the owner's answer to CS-1950 on 2026-12-05, "A: merge, pin red rows (Recommended)": CS-983's Lab verdicts merge, each red row is held at today's value, and each gets its own item to close the gap. Source: orch-11's list after CS-983's replay; the values were measured on that day's Apple results and stay in Dyno's results store.

In Lab's globe suite, the San Francisco coast view's overlap with 1.x is about 0.82, under the 0.99 limit. CS-1991 holds the row at its ceiling until this closes.

## Done when

- The cause is found: terrain, imagery, tile selection, or something else, shown with the views side by side and the inspector's per-tick data.
- It is fixed, or the difference is accepted with a stated reason and the row's limit set from that reason. The row leaves CS-1991's list or its ceiling is reset, in this change.
