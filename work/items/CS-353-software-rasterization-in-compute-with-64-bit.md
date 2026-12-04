---
id: CS-353
title: Software rasterization in compute with 64-bit atomics
kind: work
state: planned
created: 2026-11-13
project: CS-198
needs: [CS-351]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/investigations-2026-11-13.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-351. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Small triangles rasterized in compute into packed depth and ID.

Detail: `docs/design/investigations-2026-11-13.md`.

## Note (2026-12-04, rc.1)

Committed into CS-1770 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
