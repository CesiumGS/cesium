---
id: CS-1783
title: "Design: what else cesium-runtime shares across viewers, math libraries first"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1777]
---

> **Proposal.** Source: CS-1777's answer (the owner, 2026-12-04): the runtime's starting scope is styling, tile decoding, tile selection and client-side transcoding, "plus whatever else might be helpful to share (math libraries?) across viewers". Size: small (a design). Decider: owner. Filed 2026-12-04.

## Done when

- A design note lists what else every viewer re-implements and would gain from one shared implementation in cesium-runtime: math first (ellipsoids, geodesics, transforms, projections, intersection and bounding volumes), then any other candidates the reading finds.
- For each: what 2.0, 1.x and Cesium Native have today, the cost of moving it (WebAssembly calls on hot paths, precision, size), and a recommendation.
- Decisions for the owner come back as decision items, and the note settles none of them.

## Note (2026-12-05, committed)

Committed into CS-1786 in alpha.1 on the owner's word ("yes", asked whether to commit the three cesium-runtime follow-ups into alpha.1).
