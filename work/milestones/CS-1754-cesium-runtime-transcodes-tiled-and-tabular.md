---
id: CS-1754
title: "cesium-runtime transcodes vector sources and documents into 3D Tiles, shared across viewers"
kind: milestone
state: planned
created: 2026-12-04
project: CS-1648
outcome: "MVT and PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML become 3D Tiles content through cesium-runtime on the client, so 2.0 and other viewers draw them through one shared transcoder, as 1.x's MVT-to-3D Tiles case does today, without a backend tiling service."
done_when:
  - "c1: A design note (CS-1755) says how cesium-runtime transcodes these sources into 3D Tiles and whether 2.0 reads them through it, and the owner has answered its decision items. The build items it calls for are filed and join this milestone."
  - "c2: MVT tiles and PMTiles archives become decoded tiles in cesium-runtime, on the client: one glTF-shaped structure in buffers with a float64 origin per tile, through one interface every viewer uses. 2.0 draws them through that interface, styled and picked, and their serialized 3D Tiles pass the 3D Tiles validator."
  - "c3: PostGIS (through a server the app names) and GeoParquet become decoded tiles the same way, with an untiled source tiled on the client."
  - "c5: GeoJSON, KML and KMZ, and CZML become decoded tiles the same way, with KML's and CZML's time-bound values carried as the design decides."
  - "c4: A viewer other than 2.0, named by the design, loads the transcoder's output through the same interface, so the transcoder is shared."
constraints: [CS-1755 c1, CS-1787 c1, CS-1795 c2, CS-1796 c2, CS-1797 c2, CS-1798 c2, CS-1799 c5, CS-1800 c3, CS-1801 c3, CS-1802 c5, CS-1803 c5, CS-1804 c5, CS-1805 c4, CS-1806 c4, CS-1794 c2, CS-1788 c1, CS-1789 c1, CS-1791 c1, CS-1792 c1, CS-1283 c2, CS-1979 c?]
check: "demo a gallery page that draws an MVT source, a PMTiles archive, a PostGIS layer, a GeoParquet file, a GeoJSON file, a KML document and a CZML document through the transcoder's decoded tiles, with the validator passing on their serialized 3D Tiles and a second viewer loading the same tiles through the same interface"
---

## Done when

Filed on 2026-12-04 from the owner's direction (see CS-1755), and put in alpha.1 on the owner's word ("alpha.1, own milestone"): the design first, then the build. The clauses are a draft for the owner's review. The build items for c2 to c4 come from CS-1755's report.

## Check

A gallery page draws an MVT source, a PMTiles archive, a PostGIS layer and a GeoParquet file, each through cesium-runtime's transcoder, styled, with picks returning the source's properties. The 3D Tiles validator passes on the transcoder's output. The viewer the design names loads the same output.

## Not decided here

- Whether 2.0 keeps direct paths for these sources beside the transcoder (CS-557, CS-663, CS-664): CS-1755 brings it to the owner.
- A hosted tiling service: a non-goal.

## Note (2026-12-04, more sources)

The owner: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path". c5 and the check now include them. Their items (CS-661, CS-659, CS-658) wait on CS-1755 and are rescoped to its answer before they start.

## Note (2026-12-04, imagery and terrain)

CS-1755's design now also covers imagery and terrain services, on the owner's word. Building them stays with CS-279 in alpha.4; this milestone's build clauses stay the vector sources and documents.

## Note (2026-12-05, one interface)

Reworded on the owner's answer to CS-1787 (12.1, the decoded tile): every viewer, 2.0 included, draws the transcoder's decoded tiles through one interface, and their serialized 3D Tiles pass the validator.

## Note (2026-12-05, one pipeline)

The owner chose "Yes, one pipeline" (2026-12-05), after CS-1787's decoded tile: the decoded tile is cesium-runtime's one tile output for every source, 3D Tiles included (a glb decodes into the same structure). Transcoded sources (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. A viewer has one interface: select tiles, receive decoded tiles. Drawing and the view-dependent pieces (geomorphs, curved-map warps) stay with each renderer, as CS-1649 decides. Measured in Dyno against today's TypeScript path before anything gives way. Writing tiles to files is a non-goal (the owner, 2026-12-05).
