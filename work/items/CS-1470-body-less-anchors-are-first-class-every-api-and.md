---
id: CS-1470
title: "Body-less anchors are first-class: every API and subsystem states its body dependence, with a body-less test profile"
kind: work
state: planned
created: 2026-11-27
project: CS-189
---

> **Proposal** (CS-686). Source: the chief of staff's review of a host application's findings, asked for by the owner on 2026-11-28 ("do they point to architectural shortcomings we should address?"). Why now: four findings come from one shortcoming. The frames design supports body-less anchors, but subsystems still assume the Earth:

- CS-1465: `pickPosition` answers in the body anchor's coordinates;
- CS-1466: a tileset under a body-less anchor defaults its body to the Earth;
- CS-1467: lighting needs the content on the Earth;
- CS-1443: lighting warns when lit content sits far below the surface.

Size: medium (an audit, then items). Decider: the owner. Filed: 2026-11-28.

## Done when

- **An audit:** every public API that takes or returns positions or directions, and every subsystem with a body dependence (culling, lighting, atmosphere, sky, picks, clamping, terrain and imagery), is listed. For each, it says what it does under a body-less anchor today and what it should do.
- **The rule:** APIs take an optional anchor and default to the view's render root, or the API review chooses another default. No subsystem picks the Earth without being asked.
- **A body-less test profile:** a view whose render root is a body-less anchor runs the API suite and a Lab page, with no Earth in the scene.
- Each gap becomes an item, with CS-1465, CS-1466, CS-1467 and CS-1443 linked as the first ones found.

## Note (2026-12-05, committed)

Committed into CS-1752 (alpha.1) on the owner's word, triaging host-found proposals: "Commit into CS-1752 (Recommended)". CS-1518's design takes it as an input; a changed default or public API still comes back to the owner in that design's decisions.
