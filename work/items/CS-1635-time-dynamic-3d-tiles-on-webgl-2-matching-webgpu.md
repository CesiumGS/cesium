---
id: CS-1635
title: Time-dynamic 3D Tiles on WebGL 2, matching WebGPU
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-652, CS-36]
---

## Done when

- CS-652's time-dynamic 3D Tiles content draws on WebGL 2, choosing the same content at the same instants as WebGPU.
- WebGL 2's `view.support` lists time-dynamic tiles as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

Not decided here: the time model and conditions, which are CS-648's and CS-652's.
