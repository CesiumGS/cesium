---
id: CS-37
title: The globe, terrain and imagery
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-36, CS-1258, CS-555]
touches: [packages/core/src/webgl2/**]
---

The globe, terrain and imagery. Needs CS-36.

## Done when

`globe` and `imagery` within tolerance

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

Needs CS-555 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Imagery on WebGL 2 would otherwise copy WebGpuImageryCompositor before CS-555 makes it a first-party render feature in the frame graph.

From the owner's overlap pass (2026-11-30: "Resolve, show me after"). Vector marks draped on the globe on WebGL 2 are CS-1392's; this item draws the globe, terrain and imagery.
