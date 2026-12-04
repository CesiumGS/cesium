---
id: CS-314
title: One GPU tessellation engine for reprojected models, B-reps and meshes under smooth routes
kind: work
state: planned
created: 2026-11-13
project: CS-193
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, sections 3 and 8; `docs/superpowers/plans/2026-11-12-transform-graph.md`, Task 5, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Patches and the draw's placement evaluated together in compute, subdivided by screen-space error with crack-free edges, for reprojected models and B-reps; ordinary meshes under a smooth route get an H-based chord bound and a subdivision pass (today a spike, `spikes/routeTessellation.ts`).

Detail: `docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, sections 3 and 8; `docs/superpowers/plans/2026-11-12-transform-graph.md`, Task 5.

## Note (2026-12-04, rc.1)

Committed into CS-1768 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
