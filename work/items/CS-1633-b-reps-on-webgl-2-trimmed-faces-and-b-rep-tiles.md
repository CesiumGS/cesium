---
id: CS-1633
title: "B-reps on WebGL 2: trimmed faces and B-rep tiles without compute shaders, matching WebGPU"
kind: work
state: planned
created: 2026-11-29
project: CS-9
needs: [CS-305, CS-36]
---

## Done when

- Trimmed B-rep faces and CS-305's B-rep tiles draw on WebGL 2, within tolerance of the WebGPU path on the same Lab scenes.
- WebGL 2's `view.support` lists B-reps as drawn.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

WebGPU tessellates B-rep faces on the GPU with compute shaders.

Not decided here: whether WebGL 2 tessellates on the CPU (the existing `packages/core/src/brep/tessellate.ts`), uses another GPU form, or draws the tiler's fallback meshes, and what error it states for each.
