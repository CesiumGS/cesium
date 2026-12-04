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

## Note (2026-12-04, named gaps)

Shaping CS-1639, the owner chose "Same scene, named gaps" for what "matching WebGPU" means: each kind has a Lab scene that runs on both renderers, WebGL 2 matches WebGPU within a stated per-kind tolerance, and where WebGL 2 can't, the gap is named. The owner then asked that this item carry the naming. So, beyond the lines above:

- Where a kind on WebGL 2 can't match WebGPU within its tolerance, `view.support` names the gap for that kind on that renderer, with its measured size and the Lab run that measured it.
- The handbook tab on renderers lists the same gaps.
