---
id: CS-1639
title: Every content kind draws on WebGPU and WebGL 2
kind: milestone
state: planned
created: 2026-11-29
project: CS-8
outcome: On WebGPU and on WebGL 2, the globe, terrain, imagery, meshes, vectors, B-rep tiles, point clouds, Gaussian splats, voxels and time-dynamic 3D Tiles draw, and view.support lists each as required content.
done_when:
  - "c1: Meshes draw on both renderers, lit and instanced: glTF, and 3D Tiles content including b3dm, i3dm and cmpt."
  - "c2: The globe, terrain and imagery draw on both renderers, and terrain draws without cracks, the translucent globe included."
  - "c3: Vectors draw on both renderers: wide lines, polygons, decals and labels, draped on terrain, from GeoJSON, KML and KMZ, CZML, MVT, Esri services and 3D Tiles 1.0 vector and geometry tiles, through the vector seam's paint contract."
  - "c4: Point clouds draw on both renderers: glTF points and pnts, with eye-dome lighting."
  - "c5: Gaussian splats draw on both renderers, sorted."
  - "c6: Voxel grids draw on both renderers, ray-marched or as isosurfaces."
  - "c7: B-rep tiles draw on both renderers, with USD's B-reps reaching them through the B-rep tiler."
  - "c8: Time-dynamic and conditional 3D Tiles content draws on both renderers."
  - "c9: 3D Tiles' format gaps are closed: implicit tiling, multiple contents, metadata, and S2 and cylinder bounding volumes."
  - "c10: view.support lists every kind in c1 to c9 as required content on WebGPU and on WebGL 2. Each kind has a Lab scene that runs on both renderers, and WebGL 2 matches WebGPU within that kind's stated tolerance. Where WebGL 2 can't match, the gap is named in view.support and the handbook, with its measured size."
  - "c11: The Dyno scene with 10 million vector features or more holds the targets CS-1683's note sets for memory on the CPU and the GPU, load time and tick time, measured on both renderers, with run IDs cited."
constraints: [CS-36 c1, CS-38 c1, CS-37 c2, CS-1293 c2, CS-1640 c2, CS-1734 c2, CS-1735 c2, CS-1664 c2, CS-1665 c2, CS-261 c3, CS-1634 c3, CS-1334 c3, CS-1392 c3, CS-1688 c3, CS-1683 c11, CS-1756 c11, CS-557 c3, CS-558 c3, CS-658 c3, CS-659 c3, CS-661 c3, CS-1337 c3, CS-276 c4, CS-1630 c4, CS-277 c5, CS-1631 c5, CS-339 c6, CS-1632 c6, CS-576 c7, CS-305 c7, CS-304 c7, CS-1633 c7, CS-652 c8, CS-648 c8, CS-1635 c8, CS-272 c9, CS-32 c10, CS-1636 c10, CS-370 c10, CS-1689 c3, CS-1855 c10]
check: "integration-test dyno lab parity, with one scene per content kind run on WebGPU and on WebGL 2, each within its stated tolerance or a named gap, and the 10-million-feature vector scene's Dyno run against CS-1683's targets"
---

## Done when

Drafted on 2026-12-04 for the owner's review. The clauses, the check and each constraint's clause are in the front matter.

Asked what "matching WebGPU" means for alpha.1, the owner chose "Same scene, named gaps" (2026-12-04): each kind has a Lab scene that runs on both renderers, WebGL 2 matches WebGPU within a stated per-kind tolerance, and where WebGL 2 can't, the gap is named in view.support and the handbook, with its measured size. That is c10.

## Check

`dyno lab parity` runs one scene per content kind in c1 to c9 on WebGPU and on WebGL 2. Each kind's WebGL 2 result matches its WebGPU result within the tolerance its scene states, or differs by a gap that view.support and the handbook name, with its measured size. A gallery page shows `view.support` on each renderer listing every kind as required content. For c11, a Dyno run of the 10-million-feature vector scene on each renderer meets CS-1683's targets, with its run ID.

## Shaping answers

- Asked whether alpha.1 must hold the targets CS-1683 sets for vectors at 10 million features, measured, the owner chose "Yes, a measured clause" (2026-12-04). That is c11. CS-1683 designs the targets; the measurement that meets them comes with CS-261's last stage, which is built to them.

## Notes on links

- CS-32 (the shader route spike) and CS-1636 (view.support requires every kind) are linked to c10, since every WebGL 2 kind reaches the renderer through that route.

## Notes

From the owner's answer to CS-1258 (2026-11-29): "for alpha.1 the webgpu path needs to support all of this, breps, point clouds, 3dgs, voxels, vectors, globe, terrain, imagery, meshes, etc. the webgl 2 path needs to support all of these as well. time dynamic tiles across both as well. f-reps can go in a later alpha". The owner chose one new alpha.1 milestone for the drawing work ("New drawing milestone"). The rest of CS-415, CS-416, CS-494, CS-495, CS-653 and CS-668 stays in its release; their drawing items are constraints here too.

The owner, asked what their list's "etc." covers (2026-11-29), ticked "1.x's tile formats", "3D Tiles format gaps" and "GeoJSON, KML, CZML": CS-1337 (vctr and geom tiles), CS-272 (implicit tiling, multiple contents, metadata, S2 and cylinder volumes), CS-658 (CZML), CS-659 (KML and KMZ) and CS-661 (GeoJSON) joined. b3dm, i3dm and cmpt already load (`packages/core/src/io/composite.ts`) and draw as meshes.

CS-1293 (terrain cracks) and CS-1640 (its spike of watertight seams with no skirts) joined on 2026-11-29, on the owner's word ("Bring cracks into alpha.1"): terrain draws without cracks, the translucent globe included.

CS-32 (the shader route spike), CS-304 (`BrepSource.fromUsd` and healing) and CS-648 (the conditional content and motion design) joined on 2026-11-29, since alpha.1 needs them through CS-36, CS-305 and CS-652. Each item here left its earlier milestone.

CS-557, CS-558, CS-1334 (MVT, Esri services, draped vector strokes) joined from CS-560 on 2026-11-29, to break a loop between the two milestones; both are in alpha.1.

CS-1328, CS-1392 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.
