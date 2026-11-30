---
id: CS-313
title: F-reps drawn by ray marching
kind: work
state: proposed
created: 2026-11-13
project: CS-193
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/breps-and-geometry-queries.md`, "Order", steps 3 and 10, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Implicit surfaces draw by ray marching with a constant step count, sharing the pass with volumes and the black hole sketch; the query side (`sdfGeometry`) is built.

Detail: `docs/design/breps-and-geometry-queries.md`, "Order", steps 3 and 10.

The owner, on CS-1258 (2026-11-29): "f-reps can go in a later alpha", so they stay out of alpha.1.
