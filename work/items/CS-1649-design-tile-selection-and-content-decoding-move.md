---
id: CS-1649
title: "Design: tile selection and content decoding move into cesium-runtime: what moves, the engine's seam to it, threads and memory, and what stays in TypeScript"
kind: work
state: planned
created: 2026-11-29
project: CS-1648
needs: [CS-1457]
---

## Done when

- A design note in `docs/design/` says which parts of tile selection (traversal, screen-space error, the request queue, the cache) and of content decoding (tileset JSON, glTF and 3D Tiles payloads, Draco, Basis, meshopt) move into cesium-runtime, and which stay in the engine's TypeScript.
- It defines the seam between them in the terms of the content-source seam (`docs/design/content-source-seam.md`): what crosses, as which buffers, on which thread, and who owns memory and cancellation.
- It measures or cites the costs that decide it: WebAssembly size and start time, copies across the boundary, and today's selection and decode times in Dyno.
- It says what Cesium Native would share, from CS-1457's answer.
- Options with a recommendation, and decision items for the owner. The note settles none of them.

## Notes

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1".

CS-1437 (a tileset's JSON parsed and flattened in the runtime's decoder) is its first piece and joins the same milestone, CS-1651.

Not decided here:

- The relationship with Cesium Native, which is CS-1457's.
- Off-main-thread selection in TypeScript (CS-98, CS-464), which stands until this design's answer.
- The styling runtime's packaging (CS-1342).

## Note (2026-12-05, one pipeline)

The owner chose "Yes, one pipeline" (2026-12-05), after CS-1787's decoded tile: the decoded tile is cesium-runtime's one tile output for every source, 3D Tiles included (a glb decodes into the same structure). Transcoded sources (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. A viewer has one interface: select tiles, receive decoded tiles. Drawing and the view-dependent pieces (geomorphs, curved-map warps) stay with each renderer, as CS-1649 decides. Measured in Dyno against today's TypeScript path before anything gives way. Writing tiles to files is a non-goal (the owner, 2026-12-05).
