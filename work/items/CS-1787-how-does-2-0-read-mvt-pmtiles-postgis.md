---
id: CS-1787
title: "How does 2.0 read MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML through cesium-runtime, with one interface for every viewer?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "D, the decoded tile (Recommended in session): one interface for every viewer, a glTF-shaped decoded tile in buffers with a float64 origin per tile and optional float64 source columns; files only for export, serving and the validator."
answered_at: 2026-12-05T02:36:16Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.1 (`docs/design/outside-sources-in-cesium-runtime.md`, sections 9, 9.4 and 9.6): how does 2.0 read these sources, and what happens to CS-557, CS-661, CS-659, CS-658, CS-663 and CS-664?

## Options

- A. Through the transcoder's 3D Tiles output, with 2.0's glTF decode routing vector primitives into feature rows.
- B (the note's recommendation). Through the runtime's readers as rows for the vector seam (writer B), with a 3D Tiles writer (writer A) for other viewers and a parity test between the two writers.
- C. Direct TypeScript loaders as planned, with the transcoder serving other viewers only.
- D (raised in session). One interface for every viewer: the decoded tile.

## Answer (the owner, 2026-12-05)

Asked about B, the owner asked instead: "let's think about this architectrually, how might have the same interface for all vieweres here but still provide high performance and high percision? i think 1.x today does this kind of transcoding for MVT, for example. what do you think?"

The chief of staff proposed D, and the owner chose "Yes, decoded tile (Recommended)":

- **One interface.** Each runtime job returns one tile as a glTF-shaped structure in buffers: meshes and accessors, feature IDs and property tables (the EXT_mesh_features and EXT_structural_metadata model), and a float64 origin per tile. Every viewer, 2.0 included, calls the same job and gets the same structure.
- **Speed.** A viewer reads those buffers in place. No glb is written and parsed per tile. A glb or tileset file is written only when someone wants files (export, serving, the 3D Tiles validator), as a packing of the same buffers.
- **Precision.** Positions are float32 relative to the tile's float64 origin, about a millimeter across a 10 km tile. The source's float64 coordinates ride along as an optional column, for snapping and draping.
- **1.x.** Its newer URL-template tiles provider seems to build a glb in memory and parse it back, which this avoids. Whether it does that for MVT wasn't checked here.

## What follows

- CS-1754's c2, c3 and c5 and its check are reworded: every viewer, 2.0 included, draws the transcoder's decoded tiles through the one interface, and their serialized 3D Tiles pass the validator.
- The note's two writers become one structure and one serializer. Its build items 2 and 4 are rescoped to the decoded-tile structure and a serializer, and the parity test between writers becomes a round-trip test (decoded tile, glb, the validator, decoded again).
- CS-557, CS-661, CS-659 and CS-658 narrow to their 2.0 halves (source kinds over the runtime's jobs); CS-663 and CS-664 are replaced, as under B.
- Build item 1's Dyno spike measures D: the decoded tile read in place, against a glb round trip and a TypeScript decoder.

## Note (2026-12-05, one pipeline)

The owner chose "Yes, one pipeline" (2026-12-05), after CS-1787's decoded tile: the decoded tile is cesium-runtime's one tile output for every source, 3D Tiles included (a glb decodes into the same structure). Transcoded sources (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. A viewer has one interface: select tiles, receive decoded tiles. Drawing and the view-dependent pieces (geomorphs, curved-map warps) stay with each renderer, as CS-1649 decides. Measured in Dyno against today's TypeScript path before anything gives way. Writing tiles to files is a non-goal (the owner, 2026-12-05).
