---
id: CS-313
title: F-reps drawn by ray marching
kind: work
state: planned
created: 2026-11-13
project: CS-193
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/breps-and-geometry-queries.md`, "Order", steps 3 and 10, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Implicit surfaces draw by ray marching with a constant step count, sharing the pass with volumes and the black hole sketch; the query side (`sdfGeometry`) is built.

Detail: `docs/design/breps-and-geometry-queries.md`, "Order", steps 3 and 10.

The owner, on CS-1258 (2026-11-29): "f-reps can go in a later alpha", so they stay out of alpha.1.

## Note (2026-12-04, rc.1)

Committed into CS-1768 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
