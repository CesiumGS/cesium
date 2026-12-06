---
id: CS-1987
title: "Change sets move to OGC JSON-FG once a second reader or writer wants it: coordRefSys per collection, feature or geometry, and place for non-WGS 84 geometry"
kind: work
state: proposed
created: 2026-12-05
project: CS-579
needs: [CS-1947]
---

> **Proposed.** Source: CS-1947's question on JSON-FG; the owner answered "A: item, when needed (Recommended)" on 2026-12-05. Why now: CS-1947 keeps one CRS per change set in the engine's envelope, so mixed-CRS edits need separate sets. Unblocks: change sets that servers and tools read as a standard, and mixed-CRS edits in one set. Decider: owner. Starts once a second reader or writer of change sets wants JSON-FG.

OGC JSON-FG 1.0 is an approved standard (approved 2025-08-25, published 2026-04-30). `coordRefSys` may sit on the collection, the feature or the geometry. `geometry` stays WGS 84 only, and `place` carries any other CRS, so ECEF (EPSG:4978) and projected data would move to `place`. EPSG:4979's official axis order is latitude, longitude, height, while GeoJSON's is CRS84h's (longitude, latitude, height). CS-1947 made the bodies GeoJSON Features and JSON Merge Patches, with the CRS in the envelope.

## Done when

- Change sets read and write JSON-FG: `coordRefSys` where JSON-FG puts it, and `place` for geometry in any CRS other than WGS 84, with axis order stated per CRS.
- A change set may mix CRSs across features.
- The change-set JSON form's version moves, and the reader still accepts 0.3.0.

## Not decided here

- OGC API Features Part 4 (create, replace and update; still a draft): the transaction shape stays the engine's envelope until it settles.
