---
id: CS-1924
title: Does the reference-frame graph itself move into cesium-runtime, with @cesium/frames as a thin layer over it?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: whole graph in runtime (Recommended): the whole reference-frame graph in cesium-runtime, on the caller's thread, one batched query a tick; @cesium/frames a thin layer over it"
answered_at: 2026-12-05T17:32:59Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, relayed by orch-11. Section 11.1. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: blast radius.

## Question

CS-1824 already moves Earth orientation and leap seconds into cesium-runtime. Should the rest of the reference-frame graph follow (the catalog, host reference frames, routes, motion, accuracy), queried once a tick in one batch on the caller's thread, with `@cesium/frames` becoming a thin layer over it? And do `@cesium/time`'s conversions call the runtime too, or stay in TypeScript? It moves 2.0's frames and time packages and the camera layer's tick onto the runtime, and sets what every viewer's reference frames are. The note's sections 4.1, 4.4, 5 and 6.

## Options and recommendation

- **A (recommended):** the whole graph in the runtime, on the caller's thread, one batched query a tick; `@cesium/frames` a thin layer, its TypeScript giving way per the note's section 8, step 6. Costs:
  - A second module instance on the engine's thread, beside the one in CS-1649's session worker. That costs memory, a compile and an async start before the first tick can place anchors; today `@cesium/frames` places them synchronously from the first tick.
  - The globe-only bundle rule (`test/importBoundary.test.ts`, plan 5a's call 32: a globe-only viewer bundles no series, Earth orientation, EOP parser or ephemeris). Under A the module a globe-only viewer loads must not carry those tables, so they load on first precise or inertial use, as CS-1828 must anyway.
  - `@cesium/time` and `@cesium/frames` gain a dependency on the runtime's module. `Instant.fromUtc` is synchronous, so `@cesium/time`'s conversions stay in TypeScript, checked against the runtime by CS-1927's record, until the module is loaded.
  - The camera layer's tick and about 13,000 lines of `@cesium/frames` move. The measured saving against today's path is an upper bound, not a forecast (section 6.4).
- **B:** only the tables and the edges' evaluation in the runtime (time, Earth orientation, ephemerides); `@cesium/frames` keeps the graph in TypeScript and asks the runtime for the time-dependent edges once a tick. The globe-only rule holds as today, but each other viewer writes routes, accuracy and host reference frames again, and two languages split one graph. CS-1929 shrinks to the time-dependent edges and CS-1931 to calling them.
- **C:** CS-1821's pattern: the runtime holds its own graph for its jobs and other viewers; 2.0 keeps its whole TypeScript graph, checked against the runtime by a vector record. Two graphs, every change made twice. CS-1931 is dropped.

The note recommends A: other viewers get the whole graph, not only its tables, and nothing is written twice. Batched, the crossing adds nothing over the same work in TypeScript at 16 anchors a tick.

## Answer

The owner chose A through the question tool on 2026-12-05. A globe-only viewer loads the precise tables on first precise or inertial use, as CS-1828 must anyway; @cesium/time's conversions stay in TypeScript, checked against the runtime by CS-1927's record, until the module is loaded. CS-1929 and CS-1931 go ahead in full.
