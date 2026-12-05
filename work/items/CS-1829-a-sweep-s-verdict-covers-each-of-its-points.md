---
id: CS-1829
title: A sweep's verdict covers each of its points
kind: work
state: planned
created: 2026-12-04
project: CS-389
---

> **Source:** CS-1734's review (2026-12-05), relayed by orch-11. A sweep runs several settings at once, but its verdict speaks for the sweep as a whole, so a regression at one point can hide behind the others.

## Done when

- A sweep's verdict states a result for each of its points (each setting's coordinates), and the sweep fails if any point fails, naming that point.
- Tests on a recorded two-axis sweep: one point regressed fails the sweep and names the point.
