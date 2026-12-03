---
id: CS-1639
title: Every content kind draws on WebGPU and WebGL 2
kind: milestone
state: planned
created: 2026-11-29
project: CS-8
outcome: On WebGPU and on WebGL 2, the globe, terrain, imagery, meshes, vectors, B-rep tiles, point clouds, Gaussian splats, voxels and time-dynamic 3D Tiles draw, and view.support lists each as required content.
constraints: [CS-36 c?, CS-37 c?, CS-38 c?, CS-261 c?, CS-276 c?, CS-277 c?, CS-339 c?, CS-576 c?, CS-305 c?, CS-652 c?, CS-1630 c?, CS-1631 c?, CS-1632 c?, CS-1633 c?, CS-1634 c?, CS-1635 c?, CS-1636 c?, CS-1337 c?, CS-272 c?, CS-658 c?, CS-659 c?, CS-661 c?, CS-1293 c?, CS-1640 c?, CS-32 c?, CS-304 c?, CS-648 c?, CS-557 c?, CS-558 c?, CS-1334 c?, CS-1328 c?, CS-1392 c?, CS-1664 c?, CS-1665 c?, CS-1683 c?, CS-1688 c?, CS-1734 c?, CS-1735 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

From the owner's answer to CS-1258 (2026-11-29): "for alpha.1 the webgpu path needs to support all of this, breps, point clouds, 3dgs, voxels, vectors, globe, terrain, imagery, meshes, etc. the webgl 2 path needs to support all of these as well. time dynamic tiles across both as well. f-reps can go in a later alpha". The owner chose one new alpha.1 milestone for the drawing work ("New drawing milestone"). The rest of CS-415, CS-416, CS-494, CS-495, CS-653 and CS-668 stays in its release; their drawing items are constraints here too.

The owner, asked what their list's "etc." covers (2026-11-29), ticked "1.x's tile formats", "3D Tiles format gaps" and "GeoJSON, KML, CZML": CS-1337 (vctr and geom tiles), CS-272 (implicit tiling, multiple contents, metadata, S2 and cylinder volumes), CS-658 (CZML), CS-659 (KML and KMZ) and CS-661 (GeoJSON) joined. b3dm, i3dm and cmpt already load (`packages/core/src/io/composite.ts`) and draw as meshes.

CS-1293 (terrain cracks) and CS-1640 (its spike of watertight seams with no skirts) joined on 2026-11-29, on the owner's word ("Bring cracks into alpha.1"): terrain draws without cracks, the translucent globe included.

CS-32 (the shader route spike), CS-304 (`BrepSource.fromUsd` and healing) and CS-648 (the conditional content and motion design) joined on 2026-11-29, since alpha.1 needs them through CS-36, CS-305 and CS-652. Each item here left its earlier milestone.

CS-557, CS-558, CS-1334 (MVT, Esri services, draped vector strokes) joined from CS-560 on 2026-11-29, to break a loop between the two milestones; both are in alpha.1.

CS-1328, CS-1392 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.
