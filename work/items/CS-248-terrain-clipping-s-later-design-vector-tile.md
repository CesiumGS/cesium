---
id: CS-248
title: "Terrain clipping's later design: vector-tile boundaries, holes, and the 0.1 ms budget"
kind: work
state: planned
created: 2026-11-13
project: CS-189
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, section 3; `docs/design/bodies-frames-and-engineering-coordinates.md`, "Plan 5 design input: clipping, beyond the first terrain clips", made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

A brainstorm after plan 5 on what the built `ClipSet` doesn't cover: boundaries from vector tiles within the owner's 0.1 ms budget, polygons with holes in terrain clips, and the rest of the owner's list.

Detail: `docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, section 3; `docs/design/bodies-frames-and-engineering-coordinates.md`, "Plan 5 design input: clipping, beyond the first terrain clips".

## Note (2026-12-04, rc.1)

Committed into CS-1764 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
