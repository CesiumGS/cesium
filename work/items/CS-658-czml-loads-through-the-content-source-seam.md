---
id: CS-658
title: CZML loads through the content-source seam
kind: work
state: planned
created: 2026-11-17
project: CS-191
needs: [CS-552, CS-648, CS-1755, CS-1803]
---

## Done when

- CZML documents load as features with time-bound values, including models, paths, articulations and sensors' poses, and the loader is a module.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).

## Note (2026-12-04, the transcoding path)

The owner: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path". So this item needs CS-1755, the design for cesium-runtime's client-side transcoding into 3D Tiles (CS-1754). The design decides whether 2.0 reads this format through the transcoder or keeps this item's direct path, and the item is rescoped to the owner's answer before it starts.

## Note (2026-12-05, CS-1755's answers)

Narrowed by the owner's answers on CS-1755 (CS-1787, CS-1788) to its 2.0 half, over cesium-runtime's CZML reader (CS-1803), with every time-bound value in the runtime's side channel (CS-1804). Its done-when is rewritten to this before it starts.
