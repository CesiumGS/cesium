---
id: CS-1636
title: view.support requires every alpha.1 content kind on WebGPU and WebGL 2 (CS-1258)
kind: work
state: planned
created: 2026-11-29
project: CS-8
needs: [CS-1258]
---

## Done when

- The engine-profiles plan (`docs/superpowers/plans/2026-11-13-engine-profiles.md`: the content every renderer must draw, and invariant 2) names the required kinds: globe, terrain, imagery, meshes, vectors, B-rep tiles, point clouds, Gaussian splats, voxels, time-dynamic 3D Tiles, 1.x's tile formats (b3dm, i3dm, cmpt, vctr, geom), CS-272's format gaps, and GeoJSON, KML and CZML. F-reps stay optional.
- `view.support`'s `content.required` lists them on both renderers.
- The required-content invariant checks each kind on each renderer persona, and each kind's check turns on in the item that makes it draw, so main stays green.

## Notes

From the owner's answer to CS-1258 (2026-11-29): for alpha.1, WebGPU and WebGL 2 both draw every content kind (B-reps, point clouds, 3DGS, voxels, vectors, globe, terrain, imagery, meshes and time-dynamic tiles); f-reps can wait for a later alpha. It is part of CS-1639.

The owner's list ended with "etc."; asked, the owner added 1.x's tile formats, 3D Tiles' format gaps, and GeoJSON, KML and CZML (2026-11-29).

Not decided here: how any kind draws (CS-1639's other items).
