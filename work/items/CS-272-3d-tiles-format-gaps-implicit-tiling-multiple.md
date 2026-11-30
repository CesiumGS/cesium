---
id: CS-272
title: "3D Tiles format gaps: implicit tiling, multiple contents, metadata, S2 and cylinder volumes"
kind: work
state: planned
created: 2026-11-13
project: CS-191
needs: [CS-554, CS-36]
---

## Done when

Implicit tilesets and their subtrees draw (today they warn and draw nothing), every content of a tile draws, `3DTILES_metadata` is read, and S2 and cylinder bounding volumes work.

Detail: `docs/design/parity.md`, "Extension coverage".

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).

Needs CS-554 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Implicit tiling, multiple contents and S2 volumes rework the streaming code that CS-554 moves into the 3D Tiles module and tile-tree kit; CS-147 and CS-149 got the same need by CS-995 A.

Needs CS-36 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Implicit tilesets and every content of a tile draw through the mesh path; the WebGL 2 draw of that path is CS-36 (the item joined CS-1639 for that).
