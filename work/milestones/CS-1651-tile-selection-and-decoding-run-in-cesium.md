---
id: CS-1651
title: Tile selection and decoding run in cesium-runtime
kind: milestone
state: planned
created: 2026-11-29
project: CS-1648
outcome: cesium-runtime selects tiles and decodes 3D Tiles and glTF content for the engine, behind the engine's content-source seam, on both renderers.
done_when:
  - "c1: A design (CS-1649) says what of tile selection and decoding moves into cesium-runtime and the seam to it, and the owner has answered its decisions."
  - "c2: A tileset's JSON is parsed and flattened in the runtime's decoder into a defined tile table."
  - "c3: Tile selection, eviction, level-of-detail transitions and occlusion for 3D Tiles and the globe run in cesium-runtime, as the design decides, on both renderers."
  - "c4: 2.0 owns its texture and mesh decoders: Basis and Draco built for 2.0, with nothing loaded from 1.x's tree."
constraints: [CS-1649 c1, CS-1437 c2, CS-1662 c3, CS-811 c4, CS-1833 c1, CS-1834 c1, CS-1835 c1, CS-1836 c1, CS-1837 c1, CS-1838 c1, CS-1839 c1, CS-1840 c1, CS-1841 c?, CS-1842 c?, CS-1843 c3, CS-1844 c?, CS-1845 c3, CS-1847 c3, CS-1849 c?, CS-1007 c?, CS-96 c?, CS-1862 c?]
check: "demo a tileset and the globe selected and decoded by cesium-runtime on WebGPU and WebGL 2, with a Dyno run against the TypeScript path"
---

## Notes

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1". The owner put it in alpha.1.

CS-1437 joined from CS-462 (alpha.2). CS-1649 designs the move.

CS-811 joined from CS-560 on 2026-11-30.

## Note (2026-12-05, one pipeline)

The owner chose "Yes, one pipeline" (2026-12-05), after CS-1787's decoded tile: the decoded tile is cesium-runtime's one tile output for every source, 3D Tiles included (a glb decodes into the same structure). Transcoded sources (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. A viewer has one interface: select tiles, receive decoded tiles. Drawing and the view-dependent pieces (geomorphs, curved-map warps) stay with each renderer, as CS-1649 decides. Measured in Dyno against today's TypeScript path before anything gives way. Writing tiles to files is a non-goal (the owner, 2026-12-05).
