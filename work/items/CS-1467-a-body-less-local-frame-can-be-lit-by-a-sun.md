---
id: CS-1467
title: A body-less local frame can be lit by a sun direction given in that frame
kind: work
state: planned
created: 2026-11-27
project: CS-192
---

> **Proposal** (CS-686). Source: a host application placing its content in a local render root, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: a project that isn't geolocated has to be placed on the Earth at an invented site, chosen to give the sun direction it wants. Related: CS-1443 (lighting warns when lit content sits far below the surface) and CS-1339 (a view on another body lit at its own distance from the sun). Size: medium. Decider: the owner (public API and lighting semantics). Filed: 2026-11-28.

The atmosphere's sun needs the content to sit somewhere on the Earth, and `Engine.sunDirection` is a placeholder in Earth-fixed axes. A body-less local frame has no way to say where its light comes from.

## Done when

- A design note, or a section of the sky and lighting design, says how a body-less frame is lit. For example, a sun direction given in that frame's axes, and what the atmosphere and the sky do with no body.
- `Engine.sunDirection`'s placeholder is replaced, or its frame is stated.
- A test lights a body-less frame from a given direction and checks the shading, with no Earth placement.
- Decisions for the owner come back as decision items.

## Note (2026-12-05, committed)

Committed into CS-1752 (alpha.1) on the owner's word, triaging host-found proposals: "Commit into CS-1752 (Recommended)". CS-1518's design takes it as an input; a changed default or public API still comes back to the owner in that design's decisions.
