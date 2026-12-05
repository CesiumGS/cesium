---
id: CS-661
title: GeoJSON loads through the content-source seam
kind: work
state: planned
created: 2026-11-17
project: CS-191
needs: [CS-552, CS-261, CS-1755, CS-1799]
tier_override: 1
---

## Done when

- GeoJSON loads as vector features with styling, as a module.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).

## Note (2026-12-04, the transcoding path)

The owner: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path". So this item needs CS-1755, the design for cesium-runtime's client-side transcoding into 3D Tiles (CS-1754). The design decides whether 2.0 reads this format through the transcoder or keeps this item's direct path, and the item is rescoped to the owner's answer before it starts.

## Note (2026-12-05, CS-1755's answers)

Narrowed by the owner's answers on CS-1755 (CS-1787) to its 2.0 half: a source kind over cesium-runtime's GeoJSON reader (CS-1799), drawing decoded tiles. Its done-when is rewritten to this before it starts.
