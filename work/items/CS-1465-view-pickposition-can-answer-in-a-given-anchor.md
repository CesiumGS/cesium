---
id: CS-1465
title: View.pickPosition can answer in a given anchor's coordinates, as toPixel already does
kind: work
state: planned
created: 2026-11-27
project: CS-193
---

> **Proposal** (CS-686). Source: a host application placing its content in a local render root, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: a host whose render root is a local project anchor must switch to `pickPoint` to get local coordinates. Size: small. Decider: the owner (public API). Filed: 2026-11-28.

`View.pickPosition` always answers in the body anchor's (Earth-fixed) coordinates, whatever the view's render root. The host asks for an optional anchor argument, the way `toPixel` already takes one.

## Done when

- `pickPosition` takes an optional anchor and answers in that anchor's coordinates. Without one, it keeps today's answer, or the API review decides the default.
- Tests cover a body anchor, a local anchor under it, and a body-less anchor.
- `npm run surface` is rerun, and `api/surface.txt` changes in the same commit.

## Note (2026-11-29)

CS-1518 (a host's placement graph) generalizes this item: picks and positions answer in any transform node's coordinates, not only an anchor's. This item folds into it.

## Note (2026-12-05, committed)

Committed into CS-1752 (alpha.1) on the owner's word, triaging host-found proposals: "Commit into CS-1752 (Recommended)". It folds into CS-1752's c3 (answers in any node's coordinates); CS-1518's design takes it as an input.
