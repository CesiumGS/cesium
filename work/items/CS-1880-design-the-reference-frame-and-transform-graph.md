---
id: CS-1880
title: "Design: the reference-frame and transform graph moves into cesium-runtime, shared by every viewer"
kind: work
state: done
created: 2026-12-05
project: CS-1648
needs: [CS-1821, CS-1824]
claimed_by: orch-11-CS-1880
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

## Result note

The design is `docs/design/frames-graph-in-cesium-runtime.md`. It recommends the whole reference-frame graph in cesium-runtime, on the caller's thread, asked one batched placement a tick, with `@cesium/frames` as a thin layer once vector records and Dyno show no regression. The crossing was measured with a new Lab harness, `bench/framesCrossing.html` (`dyno lab framesCrossing`), run `2026-12-05T10-32-28-150Z-apple-metal-3`, checked against `2026-12-05T09-19-38-780Z-apple-metal-3`. Batched, the crossing adds nothing over the same work in TypeScript from 16 anchors a tick; at one anchor the batch costs more. Today's path does more work per anchor, so the measured ratio is an upper bound on what a runtime graph saves, not a forecast. One call per anchor costs 2 to 3 times the batch. Three decisions for the owner are written out in its section 11, each with its options' costs (the graph's move; where ephemerides come from, citing the 2026-11-08 reference-data ruling and CS-1824 as conflicting evidence; non-rigid edges), and six build items and three notes for existing items in its section 12, for the main session to file.
