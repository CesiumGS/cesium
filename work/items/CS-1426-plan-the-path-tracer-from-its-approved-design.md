---
id: CS-1426
title: Plan the path tracer from its approved design
kind: work
state: planned
created: 2026-11-25
project: CS-197
---

> **Committed by the owner (2026-11-25): the design was approved ("Approve it").** Design: `docs/superpowers/specs/2026-11-25-path-tracer-design.md`. It covers a wavefront path tracer behind the renderer seam, with a hybrid configuration, OptiX-style programs in Cesium IR that are public from the start, and streaming driven by rays.

## Done when

- An implementation plan in `docs/superpowers/plans/`, written from the design with the superpowers writing-plans skill, breaks the work into tasks. Each task names its files, tests and Dyno measurements.
- The plan orders the prerequisites:
  - CS-344, CS-345 and CS-346, one acceleration structure for the tracer and ray queries;
  - the IR features the programs need, joining CS-1402's corpus;
  - the hit-feedback interface for streaming and budgets (CS-317, CS-322);
  - render products (CS-813) and the physical camera ray model (CS-1125).
- Every public commitment the plan introduces (program types, payload declaration, material entry points, any post-stage interface change) is listed for the API review (CS-102).
- The main session files the plan's tasks as items. CS-347 becomes the plan's last task, the progressive traced view.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. For the tracer's plan:

- Texture reads at hit points take an explicit level of detail from the ray's footprint, since there are no screen-space derivatives (CS-65).
- Cesium IR should stay expressible in PTX's terms, so a future native backend on OptiX could lower IR programs to PTX.
