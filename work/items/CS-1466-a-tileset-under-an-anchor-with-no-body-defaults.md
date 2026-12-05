---
id: CS-1466
title: A tileset under an anchor with no body defaults to no body, so horizon culling stays off in local coordinates
kind: work
state: planned
created: 2026-11-27
project: CS-189
---

> **Proposal** (CS-686). Source: a host application placing its content in a local render root, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: today the host passes `body: null` to avoid it, and that path isn't tested. Size: small. Decider: the owner (a default users rely on). Filed: 2026-11-28.

A tileset placed under an anchor with no body still gets the Earth as its default body. That turns on horizon culling in the anchor's local coordinates, which can cull content wrongly.

## Done when

- A tileset under a body-less anchor defaults to no body, and so to no horizon culling. Under a body's anchor, the default stays that body.
- Tests cover both defaults, and an explicit `body: null`.
- The `TilesetOptions` documentation states the rule.

## Note (2026-12-05, committed)

Committed into CS-1752 (alpha.1) on the owner's word, triaging host-found proposals: "Commit into CS-1752 (Recommended)". CS-1518's design takes it as an input; a changed default or public API still comes back to the owner in that design's decisions.
