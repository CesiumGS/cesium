---
id: CS-1632
title: "Voxels on WebGL 2: the same grids as WebGPU, ray-marched or as isosurfaces"
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-339, CS-36]
---

## Done when

- The voxel grids CS-339 draws on WebGPU draw on WebGL 2, within tolerance on the same Lab scenes.
- WebGL 2's `view.support` lists voxels as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

CesiumJS 1.147 ray-marches voxels on WebGL 2, so CS-1580 compares against it.

Not decided here: ray-marched or isosurface forms, which is CS-339's choice.
