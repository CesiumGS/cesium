---
id: CS-819
title: "Machines can read the engine: render products, camera records, stable identity and explicit stepping"
kind: milestone
state: planned
created: 2026-11-21
project: CS-437
outcome: A simulator, a synthetic-data pipeline or a world model drives the engine step by step and reads back depth, normals, motion and IDs, with each frame's camera record and stable, labeled identity.
constraints: [CS-813 c?, CS-814 c?, CS-815 c?, CS-816 c?, CS-832 c?, CS-833 c?, CS-962 c?, CS-939 c?, CS-940 c?, CS-1081 c?, CS-1120 c?, CS-1442 c?, CS-1607 c?, CS-1608 c?, CS-1609 c?, CS-1610 c?, CS-1611 c?, CS-1612 c?, CS-1613 c?, CS-1472 c?, CS-1625 c?, CS-1667 c?]
---

## Done when

To shape: clauses (c1, c2…), one per seam, and the independent check, a script that steps a scene and reads back depth and IDs with the camera record.

## Notes

From the owner's review of 2.0's seams, 2026-11-21, after a survey of physical-AI practice. In alpha.1. The modules on top of it are proposed as CS-817. CS-452 (semantic metadata) and CS-802 (SimReady) are open decisions that CS-815 builds on.

CS-832 (the semantic metadata design, from CS-452's answer) and CS-833 (the SimReady scoping study, for CS-802) joined on 2026-11-21.

On 2026-11-24, CS-1081 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-24, CS-1120)

CS-1120 (a host-set light rig and render-product reads for looks) moved here from CS-475 at the owner's word, so it lands with alpha.1.

## Note (2026-11-26, CS-1442)

CS-1442 (a pick with nothing under the pixel resolves while the loop is idle) joined, now that a host reproduced it as a main-thread hang during pick resolution.

CS-1607, CS-1608, CS-1609, CS-1610, CS-1611, CS-1612, CS-1613, CS-1581, CS-1472, CS-1625 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

CS-1581 (picking on WebGL 2) moved to CS-416 on 2026-11-29: it needs CS-39, which is in alpha.4.

CS-961 left: folded into CS-1610 by CS-1497 A. From the owner's overlap pass (2026-11-30: "Resolve, show me after").
