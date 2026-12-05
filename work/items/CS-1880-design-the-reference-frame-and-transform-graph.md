---
id: CS-1880
title: "Design: the reference-frame and transform graph moves into cesium-runtime, shared by every viewer"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1821, CS-1824]
---

> **Source:** the owner, 2026-12-05: "how much of the frame graph idea could we pull into cesium-runtime? that seems like a very valuable thing to be able to share across viewers". Asked which frame graph, the owner chose the reference-frame and transform graph, not the render pass graph.

## Done when

- A design note in `docs/design/` says which parts of 2.0's reference-frame and transform graph move into cesium-runtime and which stay in each viewer, with options and a recommendation:
  - the frame graph itself: ICRF, ITRF, the Moon's frames, engineering frames and their time-dependent edges, warps as non-rigid edges, exact on the CPU;
  - time scales, Earth orientation and ephemerides (building on CS-1821's math crate and CS-1824's embedded tables and inertial conversion);
  - anchors and the transform graph's placements (CS-1518's design, CS-1752);
  - what stays per viewer: render roots, float32 view math, and anything per tick that would cost a crossing.
- It measures or cites the cost of calls across the boundary in batches, in Dyno, against today's @cesium/frames.
- It says how @cesium/frames and 2.0's transform graph become a thin layer over the runtime, and what a second viewer (1.x after CS-1439, a native host) would get.
- It follows the runtime's pre-release rule (CS-1648): interfaces can change until a release is stabilized.
- Decisions for the owner come back as decision items, and the note settles none of them.
