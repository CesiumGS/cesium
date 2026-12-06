---
id: CS-530
title: Release 2.0.0-alpha.1
kind: work
state: planned
created: 2026-11-15
project: CS-18
needs: [CS-526, CS-414, CS-560, CS-458, CS-459, CS-466, CS-468, CS-485, CS-486, CS-497, CS-621, CS-635, CS-606, CS-722, CS-506, CS-519, CS-561, CS-751, CS-819, CS-657, CS-857, CS-858, CS-859, CS-614, CS-1158, CS-1159, CS-1160, CS-1342, CS-1639, CS-1646, CS-1650, CS-1651, CS-1652, CS-1752, CS-1754, CS-1771, CS-1776, CS-1786, CS-1988]
release: 2.0.0-alpha.1
---

## Done when

- `hitld release make` has made 2.0.0-alpha.1, with its record and tag, on the owner's word, and every gate this item needs was met first.

## Notes

The release item for 2.0.0-alpha.1 (the owner's answer to CS-455, the release ladder): a host can build on it; the API may still change. Which milestones it needs is CS-526; once answered, they join its needs.

CS-506 (initiatives and release gates are settled) and CS-519 (Dyno switches between the engine and the work) joined on 2026-11-21, on the owner's word in a sweep of milestones that were in no release.

CS-561 (the Work page shows the live system, committed from proposed) and CS-751 (the owner's views) joined on 2026-11-21, in the same sweep.

CS-819 (machines can read the engine) joined on 2026-11-21, on the owner's word in a review of 2.0's seams.

CS-657 (content projects onto any surface, which holds CS-261), CS-857 (subdivision surfaces have a measured path), CS-858 (meshes can be edited) and CS-859 (the engine starts fast) joined on 2026-11-21, from the owner's review of the Health view's exceptions.

CS-614 (the branch is a clean, modern 2.0 build) joined from rc.1 on 2026-11-21, on the owner's word: 1.x leaves and the new build lands before alpha.1 publishes, and the package move goes once into the final layout.

On 2026-11-23 its loose work items joined milestones, since a release needs whole milestones (CS-1157): new milestones CS-1158 (hostile content), CS-1159 (time and reference frames) and CS-1160 (cameras), and existing ones (CS-560, CS-819, CS-621, CS-614, CS-466).

CS-1342 (the styling runtime builds, ships and loads as job types) joined on 2026-11-24, when the owner planned CS-1324 and CS-1208 ("Plan all four").

CS-1639 (every content kind draws on WebGPU and WebGL 2) joined on 2026-11-29, from the owner's answer to CS-1258: both renderers draw B-reps, point clouds, 3DGS, voxels, vectors, the globe, terrain, imagery, meshes and time-dynamic tiles in alpha.1; f-reps wait for a later alpha.

## Note (2026-11-29, the WGSL restructure)

The WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.6) keeps three of its items in alpha.1, rescoped: CS-1208 (through CS-1342), CS-1433 (through CS-859) and CS-1170 (through CS-560, CS-1536 B). Before alpha.1 closes, in order:

1. CS-1435: the workspace's crates, the private tree's crate (`cesium-style-tree`) among them, with the layering check. It joins CS-1342.
2. F3: the private tree, its column evaluator, and its WGSL writer, with readback tests, once filed. (Its 1.x GLSL writer was dropped on the owner's word, 2026-12-05: no shader code goes through cesium-runtime to 1.x.)
3. CS-1170: the MapLibre front end over the tree.
4. CS-1433: cesium-runtime's module loads during `Engine.create`, measured with the tree and the MapLibre front end in it.

Not on alpha.1's path: the shader module (CS-57, CS-58), the stub spike (F1), the 1.x front end (F4) and Slang styles (CS-1463). MapLibre expressions reach WebGPU in alpha.1; on WebGL 2 they wait for the shader module and naga's GLSL.

CS-1646 (tests are fast, hermetic and trusted under load) joined on 2026-11-29, on the owner's word.

CS-1650, CS-1651 and CS-1652 (cesium-runtime's vector preparation, tile selection and decoding, and its relationship with Cesium Native) joined on 2026-11-29, on the owner's word. CS-1342 already was in alpha.1 and moved to the same project, CS-1648.
