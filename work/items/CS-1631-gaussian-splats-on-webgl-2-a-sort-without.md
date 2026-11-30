---
id: CS-1631
title: "Gaussian splats on WebGL 2: a sort without compute shaders, matching WebGPU"
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-277, CS-36]
---

## Done when

- Gaussian splats draw on WebGL 2, sorted without compute shaders, within tolerance of CS-277's WebGPU path on the same Lab scenes.
- WebGL 2's `view.support` lists splats as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

CesiumJS 1.147 draws splats on WebGL 2, so CS-1580 compares against it.

Not decided here: where the sort runs (a worker, or render passes).
