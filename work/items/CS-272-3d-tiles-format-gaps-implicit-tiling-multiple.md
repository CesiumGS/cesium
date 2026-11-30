---
id: CS-272
title: "3D Tiles format gaps: implicit tiling, multiple contents, metadata, S2 and cylinder volumes"
kind: work
state: planned
created: 2026-11-13
project: CS-191
---

## Done when

Implicit tilesets and their subtrees draw (today they warn and draw nothing), every content of a tile draws, `3DTILES_metadata` is read, and S2 and cylinder bounding volumes work.

Detail: `docs/design/parity.md`, "Extension coverage".

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).
