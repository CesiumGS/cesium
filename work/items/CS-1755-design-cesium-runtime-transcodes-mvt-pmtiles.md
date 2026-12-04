---
id: CS-1755
title: "Design: cesium-runtime transcodes MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML into 3D Tiles on the client, shared across viewers"
kind: work
state: planned
touches: [docs/design]
created: 2026-12-04
project: CS-1648
needs: [CS-1461]
---

> **Committed by the owner (2026-12-04):** "i also want it to be the place where to do transcoding of other tile based things into 3D tiles, like MVT PBTiles, PostGIS, GeoParquet, stuff like that. it wouldn't be as full-fledge as the backend tiling service (ion or otherwise), but would cover the usecase that 1.x already does: transcoding MVT into 3D tiles for rendering in CesiumJS. I want the runtime to cover that, too, so it can be shared across viewers". Asked which release, the owner chose alpha.1, in its own milestone (CS-1754).

## Why

Today 2.0's plan loads these sources directly: CS-557 decodes MVT straight into feature rows, and CS-663 and CS-664 load PostGIS and GeoParquet as vector features. A transcoder in cesium-runtime turns them into 3D Tiles content instead, so any viewer that reads 3D Tiles draws them, and 2.0, Cesium Native and the integrations share one implementation. It is lighter than a backend tiling service: it covers what a client can do on its own, for one view's data.

## Done when

- **A design note** in `docs/design/`, alongside `vector-seam.md` and the tile-selection note (CS-1649), covering:
  - **the sources:** MVT tiles (protobuf `.pbf`), PMTiles archives (the owner's "PBTiles"; the note covers both), PostGIS through a server the app names, GeoParquet files, GeoJSON, KML and KMZ, and CZML; and how a new source joins later;
  - **time and documents:** how CZML's time-bound values (models, paths, articulations, sensors' poses) and KML's time spans, folders, styles and network links carry over into tiled content, or which parts stay outside the transcoder, with the reason;
  - **the output:** which 3D Tiles content the transcoder writes (tileset JSON and glTF with which vector and feature-metadata extensions), how source properties become feature metadata, and how it validates;
  - **tiling on the client:** how an untiled source (GeoParquet, a PostGIS query) gets a tile tree, overzoom past a tiled source's last level, and what is left to a backend tiling service, as a stated non-goal;
  - **2.0's own path:** whether 2.0 reads these sources through the transcoder or keeps direct paths (CS-557's MVT, CS-663's PostGIS, CS-664's GeoParquet, CS-661's GeoJSON, CS-659's KML and CS-658's CZML), with the cost of each measured or cited (decode time, memory, records built), and how it fits the content-source seam;
  - **sharing:** the transcoder's interface for other viewers, through cesium-runtime's C interface (CS-1129) and Cesium Native (CS-1457's answer), and what a viewer other than 2.0 needs to load its output;
  - **1.x's case:** what 1.x does today for MVT, read from its source with the date, and what the transcoder covers of it. "Can't tell" is fine.
- **The build items** the design calls for are listed in its report, with their needs, for the main session to file into CS-1754.
- Decisions for the owner come back as decision items, and the note settles none of them. No handbook change until the owner agrees.

## Not decided here

- The vector seam's contract and drawing (CS-1461, CS-261).
- What moves into cesium-runtime for tile selection and decoding in general (CS-1649).
- Any hosted tiling service.

## Note (2026-12-04, more sources)

The owner, after reading the handbook: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path". So GeoJSON, KML and KMZ, and CZML are sources of this design too, and CS-661, CS-659 and CS-658 wait on it, as CS-557 does.
