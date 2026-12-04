---
id: CS-354
title: Bindless textures and a visibility buffer
kind: work
state: planned
created: 2026-11-13
project: CS-198
needs: [CS-351]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/risks.md`; `docs/design/geometry-through-placement-review.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-351. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Reassessed at 2.0 GA: bindless materials on the existing seam, then a visibility-buffer main pass if measured to win.

Detail: `docs/design/risks.md`; `docs/design/geometry-through-placement-review.md`.

## Note (2026-11-25)

CS-1407 (the IR composition design) asks for a measurement of whether a visibility-buffer path frees most of the engine's own between-stage values (9 engine locations and 4 named slots today, 13 of WebGPU's 16). That measurement belongs here rather than in an item of its own. (CS-1407 closed without merging; the question stands for CS-1421's allocator.)

## Note (2026-12-04, rc.1)

Committed into CS-1770 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
