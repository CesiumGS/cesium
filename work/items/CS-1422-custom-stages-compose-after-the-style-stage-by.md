---
id: CS-1422
title: Custom stages compose after the style stage by linking names
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1403, CS-1421, CS-1459]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- A custom stage, as WGSL, composes after the style stage by linking names: it reads `StyleOutputs` as typed inputs and declares any other inputs by name, and the allocator (CS-1421) gives each its transport.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): a custom stage is WGSL, not Cesium IR.
