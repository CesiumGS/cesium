---
id: CS-318
title: Multi-view priority, view weights, and fair queueing of an origin across tilesets
kind: work
state: planned
created: 2026-11-13
project: CS-194
needs: [CS-1662, CS-1834, CS-1835]
---

## Done when

Measured with L1′ on two tilesets sharing an origin and on two views with unequal weights; visible terrain no longer waits behind another tileset's prefetches.

Detail: `docs/design/tile-selection-and-memory.md`, "Multi-view priority" and "Scheduling across tilesets (to try)".

## Note (2026-12-05, CS-1649's design)

Built in cesium-runtime's session (CS-1843), in its arbitration (the design's sections 4.3 and 4.4), not in `streaming/`. Its detail, "Scheduling across tilesets (to try)", brings request classes, aging and preemption of in-flight prefetch with it. Its measure stands: L1′ on two tilesets sharing an origin and on two views with unequal weights.

Needs CS-1662 (`Budgeted` as built in the session), CS-1834 (the engine's arbiter, answered A) and CS-1835 (what in the runtime, pace in the host, answered A). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
