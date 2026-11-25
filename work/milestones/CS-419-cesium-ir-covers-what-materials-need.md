---
id: CS-419
title: Cesium IR covers what materials need
kind: milestone
state: planned
created: 2026-11-14
project: CS-10
outcome: "Cesium IR has noise, textures and samplers, matrices, screen-space derivatives, bounded loops and structs, so the MaterialX and user programs that use them compile."
constraints: [CS-64 c?, CS-65 c?, CS-66 c?, CS-67 c?, CS-68 c?, CS-69 c?, CS-548 c?, CS-549 c?, CS-550 c?, CS-571 c?, CS-905 c?, CS-1402 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "gaps" of CS-10 (its `milestones` list and its items' `milestone` key). Its 6 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Gaps" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

On 2026-11-24, CS-905 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25)

CS-1402 (a corpus of real user shaders orders the IR's gap list) joined on the owner's CS-1400: what real user shaders need drives the IR's features.
