---
id: CS-1912
title: 2.0's binding to the runtime's GPU executor in @cesium/core, with the CPU path's fallback on WebGL 2
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1910, CS-1206, CS-1905]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 6. It carries out CS-1852's question as CS-1857 answered it.

## Done when

- `@cesium/core` attaches the shared GPU device as CS-1905 decides.
- It copies read columns from its slabs into the executor's sets (the note's section 4.4), and adds the view-projection, the depth pyramid and the per-set origin offsets to CS-1206's declarations.
- It posts per-tick inputs and draws attribute columns through each kind's style stage and the ramp.
- It follows lost and restored devices and executor traps, and falls back to the CPU path's columns and shapes on WebGL 2.
