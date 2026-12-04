---
id: CS-356
title: "Capacity follow-ups: a size-class allocator, material texture arrays, one packed record buffer"
kind: work
state: planned
created: 2026-11-13
project: CS-198
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/gpu-limits-and-capacities.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

Each when its trigger shows: streaming churn measured, a translucent shader needing more than 16 textures, a pass needing headroom.

Detail: `docs/design/gpu-limits-and-capacities.md`.

## Note (2026-12-04, rc.1)

Committed into CS-1770 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
