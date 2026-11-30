---
id: CS-1634
title: "Vectors on WebGL 2: lines, polygons, decals and labels, matching WebGPU"
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-261, CS-36, CS-1392, CS-1328, CS-1333]
---

## Done when

- CS-261's wide lines, polygons and decals, and labels, draw on WebGL 2 within tolerance of WebGPU on the same Lab scenes, with CS-1328's CPU label collision and CS-1392's draping.
- WebGL 2's `view.support` lists vectors as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

CS-1392 and CS-1328 were proposed; they move to planned with this item.

Not decided here: the vector design itself (CS-258, CS-1461).

Needs CS-1333 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Labels drawn on WebGL 2 use the glyph method (coverage kernel or distance-field atlas) that CS-1333's spike decides.
