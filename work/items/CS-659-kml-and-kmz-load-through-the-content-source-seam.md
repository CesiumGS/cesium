---
id: CS-659
title: KML and KMZ load through the content-source seam
kind: work
state: planned
created: 2026-11-17
project: CS-191
needs: [CS-552, CS-261]
---

## Done when

- KML and KMZ load as features with styles, folders and time spans, as a module.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

Joined CS-1639 (alpha.1) on 2026-11-29, on the owner's word: it draws on WebGPU and WebGL 2 alike, through the mesh and vector paths (CS-36, CS-1634).

Needs CS-261 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: KML placemarks, lines and polygons are vector features drawn by the wide-line and polygon path, as GeoJSON's loader (CS-661) already needs it.
