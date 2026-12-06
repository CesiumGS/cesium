---
id: CS-1953
title: The pick window draws section caps, and GraphStages and render features that use IDs are reported while the switch is on
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1919]
---

> **Source:** CS-1919's Opus review, relayed by orch-11 on 2026-12-05. Section caps aren't new scope: CS-1609's design check named them, and `docs/design/pick-query-service.md` (line 71) has the window draw "the same clips and section caps"; the 4a-1 split dropped them.

## Done when

- The pick window draws section caps the way the color pass does, so a pick on a cap returns its feature.
- GraphStages and host render features that write IDs are reported (by name) while the pick-window switch is on, until CS-1944's pick hook lands.
- The handbook, comments and changeset no longer say the window draws "every kind of draw" where a kind has no window variant.
