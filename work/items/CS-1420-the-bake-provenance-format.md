---
id: CS-1420
title: "The bake-provenance record: cesium-runtime's version, the style's hash, input versions, the evaluator's build and the math contract"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1414, CS-1459]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- A baked result records cesium-runtime's version, the style source's hash, its inputs' versions, the evaluator's build and CS-1414's math contract, so it can be invalidated and reproduced.
- The record follows the owner's answer on bit-for-bit transcendentals (CS-1414).

## Note (2026-11-28)

CS-1413 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): no IR version; the need on CS-1208 is dropped.
