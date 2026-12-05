---
id: CS-1783
title: "Design: what else cesium-runtime shares across viewers, math libraries first"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1777]
claimed_by: orch-11-CS-1783
---

> **Proposal.** Source: CS-1777's answer (the owner, 2026-12-04): the runtime's starting scope is styling, tile decoding, tile selection and client-side transcoding, "plus whatever else might be helpful to share (math libraries?) across viewers". Size: small (a design). Decider: owner. Filed 2026-12-04.

## Done when

- A design note lists what else every viewer re-implements and would gain from one shared implementation in cesium-runtime: math first (ellipsoids, geodesics, transforms, projections, intersection and bounding volumes), then any other candidates the reading finds.
- For each: what 2.0, 1.x and Cesium Native have today, the cost of moving it (WebAssembly calls on hot paths, precision, size), and a recommendation.
- Decisions for the owner come back as decision items, and the note settles none of them.

## Note (2026-12-05, committed)

Committed into CS-1786 in alpha.1 on the owner's word ("yes", asked whether to commit the three cesium-runtime follow-ups into alpha.1).

## Result (2026-12-04)

The design note is `docs/design/cesium-runtime-shared-math.md`. It recommends one geospatial math crate in cesium-runtime, used inside its jobs (ellipsoids with 2.0's height correction, local frames, Karney's geodesics and rhumb lines, the closed-form projections the readers and protocols need), with each viewer keeping its per-call math, checked against the runtime's by one vector record. Bounding volumes and culling go where CS-1649 puts selection. It writes out four decisions for the owner (section 11: the shared crate, the geodesic, reprojection, and CZML's inertial positions) and five follow-ups (section 12). It settles none of them. No Dyno run was needed: no recommendation depends on the cost of a call into WebAssembly, and the one option that would is gated on a measurement first (section 10.1).
