---
id: CS-1232
title: VectorStyle on Cesium IR
kind: work
state: dropped
reason: "Merged into CS-1644 (F4), cesium-runtime's 1.x styling front end (docs/design/wgsl-input.md §12 and §13): VectorStyle moves to it with FeatureStyle."
created: 2026-11-24
project: CS-10
needs: [CS-1459]
---

> **Proposal.** Source: CS-55's review, relayed by orch-11 (2026-11-24). Why now: the plan lists it, and no item covers it. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- `VectorStyle` compiles through Cesium IR as `FeatureStyle` does after CS-55, with its existing tests unchanged.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.
