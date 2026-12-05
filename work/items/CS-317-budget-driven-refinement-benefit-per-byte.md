---
id: CS-317
title: "Budget-driven refinement: benefit per byte"
kind: work
state: planned
created: 2026-11-13
project: CS-194
needs: [CS-1662, CS-1834]
---

## Done when

Budgeted beats Stepwise on FLIP at equal or fewer bytes on fast and slow links across photogrammetry, OSM and design models. Real users' links (CS-179) inform the defaults.

Detail: `docs/history/budgeted-selection-milestone.md`, "Then the planned work"; `docs/design/tile-selection-and-memory.md`, "Budget-driven refinement".

## Note (2026-12-05, CS-1649's design)

Built in cesium-runtime's session (CS-1843): benefit per cost within the session's grant, with decode-aware cost and shortest job first as cost terms (the design's section 4.4). Its measure stands.

Needs CS-1662 (`Budgeted` as built in the session) and CS-1834 (the engine's arbiter, answered A). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
