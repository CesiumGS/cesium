---
id: CS-1450
title: "Front ends lift naga's IR into Cesium IR: WGSL through naga's reader, Slang through SPIR-V"
kind: work
state: dropped
reason: "Dropped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): no lift into Cesium IR; naga's IR is read only by CS-1463's interpreter."
created: 2026-11-25
project: CS-10
needs: [CS-57, CS-1435, CS-1459]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. It changes CS-58's approach, and CS-1401 reuses it.

## Done when

- The front ends lift naga's IR into Cesium IR: WGSL through naga's reader, and Slang through SPIR-V into naga, in the runtime workspace's front-end crates (CS-1434).
- CS-58's done-when fixtures pass through the new path, with their diagnostics and spans.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
