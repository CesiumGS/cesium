---
id: CS-819
title: "Machines can read the engine: render products, camera records, stable identity and explicit stepping"
kind: milestone
state: planned
created: 2026-11-21
project: CS-437
outcome: A simulator, a synthetic-data pipeline or a world model drives the engine step by step and reads back depth, normals, motion and IDs, with each frame's camera record and stable, labeled identity.
done_when:
  - "c1: A view hands out render products beside color: depth, normals, motion vectors, and instance and semantic IDs, and a host can set its own light rig and read the products it needs for its own looks."
  - "c2: Each rendered tick has a camera record with intrinsics, an off-center principal point and a named distortion model."
  - "c3: Scene content has stable identity and semantic labels that don't depend on load order. A saved feature ID has one persisted format, and change sets name a feature by the source's own key with the engine's stable ID beside it."
  - "c4: The host steps the engine: it advances to a time, waits until the scene is settled, renders and reads back, with no wall-clock dependence."
  - "c5: Picks settle in one place under one rule for what an answer holds and which hit wins: single, rectangle and drill picks, through one ID pass, with a CPU geometry backend. Pick IDs are reused as draws unload, so long sessions don't wrap, and a pick over empty space resolves while the loop is idle. The pick window's cost and draw removal's cost are measured in Dyno."
constraints: [CS-813 c1, CS-1120 c1, CS-814 c2, CS-939 c2, CS-815 c3, CS-832 c3, CS-833 c3, CS-940 c3, CS-1081 c3, CS-962 c3, CS-816 c4, CS-1607 c5, CS-1608 c5, CS-1609 c5, CS-1919 c5, CS-1920 c5, CS-1921 c5, CS-1922 c5, CS-1923 c5, CS-1610 c5, CS-1611 c5, CS-1612 c5, CS-1613 c5, CS-1667 c5, CS-1472 c5, CS-1442 c5, CS-1625 c5, CS-1464 c5, CS-924 c3, CS-1047 c3, CS-1281 c5, CS-1285 c5, CS-1953 c5, CS-1952 c5]
check: "integration-test a script that steps a scene to a time, waits until it is settled, and reads back depth, normals, motion and IDs with the tick's camera record and stable, labeled identity"
---

## Done when

Drafted on 2026-12-04 for the owner's review: one clause per seam, as the earlier note asked. The clauses, the check and each constraint's clause are in the front matter.

## Check

A script steps a scene to a given time, waits until it is settled, renders, and reads back depth, normals, motion vectors and instance and semantic IDs, with that tick's camera record. Two runs that load the same content in different orders report the same stable IDs and labels. Rectangle and drill picks over the same scene agree with the ID image. The Dyno runs for the pick window and draw removal are cited by run ID.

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
