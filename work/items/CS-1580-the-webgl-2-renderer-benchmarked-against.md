---
id: CS-1580
title: The WebGL 2 renderer benchmarked against CesiumJS 1.147 by content type, with each performance gap found and fixed
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-36, CS-37, CS-38, CS-39, CS-1152]
---

> **Planned** by the owner on 2026-11-29: "when we get to implementing the webgl 2 renderer, we should benchmark it against cesium 1.147 for different content types and see if there are perf gaps in our webgl 2 implementation that we need to fix".

Dyno already runs CesiumJS 1.147 as its 1.x baseline. The WebGL 2 plan (`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`) checks image parity with 1.x but measures no performance against it. This item measures the WebGL 2 renderer against 1.147 on the same scenes, content type by content type, once first draws, the globe, lighting and instancing, and styles have landed. GPU time per tick is compared only once CS-1152 measures it the same way for both engines.

## Done when

- A Dyno suite runs the WebGL 2 renderer and CesiumJS 1.147 on the same scenes and cameras for each content type: 3D Tiles meshes, photogrammetry, terrain with imagery, instanced models, point clouds and styled tiles.
- For each scene it records CPU and GPU time per tick (CS-1152's like-with-like method), load time to a settled view, and memory, with the run IDs in the item's report.
- Each gap past a stated tolerance gets its own item under CS-9, with its cause measured (a profile or a Dyno sweep), not guessed. Gaps where 2.0 is slower by design are stated as such, with the reason.
- The handbook's WebGL 2 section states the comparison and its run IDs.
