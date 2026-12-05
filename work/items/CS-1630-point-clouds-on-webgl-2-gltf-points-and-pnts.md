---
id: CS-1630
title: "Point clouds on WebGL 2: glTF points and pnts with eye-dome lighting, matching WebGPU"
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-276, CS-36, CS-1844]
---

## Done when

- glTF points and `pnts` tiles draw on WebGL 2 with eye-dome lighting, within tolerance of CS-276's WebGPU path on the same Lab scenes.
- WebGL 2's `view.support` lists point clouds as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

CesiumJS 1.147 draws point clouds with eye-dome lighting on WebGL 2, so CS-1580 compares against it.

Not decided here: how WebGL 2 forms the points without compute shaders (the executor's call, or a question if it changes the shared path).

## Note (2026-12-05, CS-1649's design)

pnts is decoded in cesium-runtime by CS-1844 into the decoded tile, and this item draws it on WebGL 2. Its pnts parsing, if any, comes from CS-1844. Needs CS-1844, for pnts only. Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
