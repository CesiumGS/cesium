---
id: CS-1418
title: Instances as a rate in Cesium IR
kind: work
state: dropped
reason: "Merged into CS-1416 (docs/design/wgsl-input.md §12). Instances are a declared rate."
created: 2026-11-25
project: CS-10
needs: [CS-1208, CS-1459]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- Instances are a rate of their own in Cesium IR, as `ir-composition.md` defines it, with conformance vectors (CS-1208).

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
