---
id: CS-1773
title: "The handbook's gaps table names the item that plans each gap, and reads each row's status from the tracker"
kind: work
state: planned
touches: [handbook/src/costs.tsx, handbook/src, test]
created: 2026-12-04
project: CS-18
needs: [CS-679]
---

> **Source:** the owner, reading the handbook on 2026-12-04, found rows marked "Not planned yet" for work the tracker plans ("also these are planned, no? they should be if not"). Every one is planned; the table is stale.

## Done when

- Each row of the gaps table in `handbook/src/costs.tsx` names the items that plan it, and its status (covered, planned, not planned yet) and release come from those items' states and milestones in the tracker, not from a hand-set field. A row with no item says "Not planned yet" only because no open item names it.
- Today's stale rows point at their items:
  - Whole-world flat maps, and 2D and Columbus view: CS-253 (one item, through a world-spanning CRS root, in CS-473, alpha.4).
  - Imagery draped on 3D Tiles: CS-656 (CS-657, alpha.1).
  - Particles: CS-638 and CS-639 (CS-641, alpha.4). Clouds: CS-286 (rc.1's later roadmap). Panoramas: CS-667 (CS-674, alpha.5).
  - I3S: CS-558 (alpha.1). Voxels: CS-339 and CS-1632 (alpha.1). Clipping: CS-1119 (alpha.3). Time-dynamic content: CS-652 and CS-1635 (alpha.1). Widgets: CS-585 to CS-589 (alpha.5).
  - Other imagery and terrain sources: the items the owner's answer on them gives.
- A test fails when a row names an item that doesn't exist, or a row's shown status disagrees with its items.
- The tab's "checked" date is updated.
