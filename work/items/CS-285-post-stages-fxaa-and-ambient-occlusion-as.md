---
id: CS-285
title: "Post stages: FXAA and ambient occlusion as stages, and a slot before the opaque pass"
kind: work
state: planned
created: 2026-11-13
project: CS-192
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/custom-post-processing.md`, "First interface built", made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

FXAA moves onto the post-stage interface (the sky plan's skipped Task 18) and ambient occlusion becomes a stage once a second stage needs a `beforeOpaque` slot with declared inputs.

Detail: `docs/design/custom-post-processing.md`, "First interface built".

## Note (2026-12-04, rc.1)

Committed into CS-1767 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
