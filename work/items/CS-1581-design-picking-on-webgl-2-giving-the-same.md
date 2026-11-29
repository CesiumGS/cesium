---
id: CS-1581
title: "Design: picking on WebGL 2, giving the same answers as WebGPU through the pick query service"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-36, CS-37, CS-38, CS-39, CS-1503]
---

> **Planned** from CS-1503's round 2 (the pick query service), relayed by orch-11 on 2026-11-29. CS-1574 narrowed WebGL 2 out of CS-1503: there, a pick settles "unsupported" at once, behind `RenderDevice.canPick`. This item designs the WebGL 2 side.

It inherits CS-1503's draw-slot space and hold, the pick query service and its reasons, and `identityAt`.

## Done when

- A design note says how WebGL 2 serves picks through the same service, with the same answers as WebGPU: render-target-only ID windows; ties under the shared rule for which hit wins; readback; and a destroy seam for `gl.delete*`, covering `webgl2/probe.ts`'s own deletes as well.
- It names the parity rows that show both backends give the same answer, and the steps that build it, each as its own item, as CS-1578 set for CS-1503.

## Also

CS-40's pick half moves here; CS-40's done-when narrows to outputs and custom shader rows.
