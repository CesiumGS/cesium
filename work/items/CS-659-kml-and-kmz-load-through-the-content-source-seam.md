---
id: CS-659
title: KML and KMZ load through the content-source seam
kind: work
state: planned
created: 2026-11-17
project: CS-191
needs: [CS-552, CS-261, CS-1755, CS-1802]
---

## Done when

- KML and KMZ load as features with styles, folders and time spans, as a module.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).

Needs CS-261 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: KML placemarks, lines and polygons are vector features drawn by the wide-line and polygon path, as GeoJSON's loader (CS-661) already needs it.

## Note (2026-12-04, the transcoding path)

The owner: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path". So this item needs CS-1755, the design for cesium-runtime's client-side transcoding into 3D Tiles (CS-1754). The design decides whether 2.0 reads this format through the transcoder or keeps this item's direct path, and the item is rescoped to the owner's answer before it starts.

## Note (2026-12-05, CS-1755's answers)

Narrowed by the owner's answers on CS-1755 (CS-1787, CS-1788) to its 2.0 half: network links, overlays and drawing, over cesium-runtime's KML reader (CS-1802), with time values in the runtime's side channel. Its done-when is rewritten to this before it starts.
