---
id: CS-293
title: "Translucency pass costs: blended-draw rectangles, empty pixels, the frustum"
kind: work
state: planned
created: 2026-11-13
project: CS-192
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/bodies-frames-and-engineering-coordinates.md`, "Carried forward from frames plan 4b", made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

The translucency passes clip to the blended draws' screen rectangle, the exact-mode sort skips empty pixels, and `translucentRange` respects the frustum.

Detail: `docs/design/bodies-frames-and-engineering-coordinates.md`, "Carried forward from frames plan 4b".

## Note (2026-12-04, rc.1)

Committed into CS-1767 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
