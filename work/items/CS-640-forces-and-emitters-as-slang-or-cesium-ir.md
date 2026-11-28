---
id: CS-640
title: Forces and emitters as Slang or Cesium IR functions, with emitters in the transform graph
kind: work
state: planned
created: 2026-11-17
project: CS-637
needs: [CS-639, CS-1459]
---

## Done when

- An app writes forces and emitters as Slang or Cesium IR functions, and an emitter rides any transform-graph node.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

## Note (2026-11-25)

Under the owner's CS-1400, a user's Slang force or emitter lowers to Cesium IR through CS-1401; it doesn't reach the engine directly.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
