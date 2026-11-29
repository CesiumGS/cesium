---
id: CS-1527
title: A Dyno scenario measures the body occluder's culling under a curvilinear map
kind: work
state: planned
created: 2026-11-29
project: CS-12
needs: [CS-90]
---

> **Planned** from CS-90's fifth round, relayed by orch-11 on 2026-11-29, under the owner's CS-1502 A (partial scales only from measured bounds).

CS-1502 A states a cost in culling: while tiles lack measured bounds, the occluder falls back to the last completed walk. That cost isn't measured yet.

## Done when

- A Dyno scenario flies a view under a curvilinear map while terrain streams, and records how many tiles the body occluder culls per tick, against an oracle that culls with true heights.
- It runs on main before and after CS-90, cited by run ID, and the numbers go on CS-1502.

## Note (2026-11-29, from CS-90 round 6)

The measurement also covers `capCount` and `floorKeep` walking the tree again on every signature change while tiles stream.
