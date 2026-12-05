---
id: CS-98
title: Tile selection off the main thread
kind: work
state: dropped
reason: "overtaken by the session (CS-1649 10.7 A)"
created: 2026-11-13
project: CS-12
needs: [CS-96, CS-97, CS-449, CS-1649]
touches: [packages/core/src/scene/tileSelection.ts, packages/core/src/tiles/**]
---

Tile selection off the main thread. Needs a fresh profile (CS-96), then the transferable tile table (CS-97).

From the owner's overlap pass (2026-11-30: "Resolve, show me after"). Needs CS-1649: tile selection may move into cesium-runtime (CS-1651), and off-main-thread selection in TypeScript waits for that design's answer. CS-96, CS-97, CS-449 and CS-464 follow it.

## Note (2026-12-05, CS-1649's design)

Overtaken by cesium-runtime's session (CS-1843), on the owner's answer to CS-1840 (CS-1649's decision 10.7, "A: retire it"): selection leaves the engine's thread by moving into the runtime.
