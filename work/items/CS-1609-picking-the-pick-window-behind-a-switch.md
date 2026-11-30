---
id: CS-1609
title: "Picking: the pick window behind a switch, measured in Dyno"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1608, CS-1667]
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 4a, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The pick window, redrawn on demand, runs behind a switch, and Dyno measures it against today's full-screen ID target (CS-1500): a pick's latency and the per-tick cost.

## Notes

- Arm B stops writing `featureId.msaa`.
- The depth-space gate: its invariants, its compare under reverse-Z, and a single-sample depth texture.
- The slot-only atomic min on overflow.
- The shared-edge row on rays only.
- Drill peels past the gate.
- The arms: hidden, a 16-peel drill and a 256-pixel rectangle.
- If the gate fails, it files a decision that 4b needs.
