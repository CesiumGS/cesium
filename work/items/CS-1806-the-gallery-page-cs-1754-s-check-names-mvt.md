---
id: CS-1806
title: "The gallery page CS-1754's check names: MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML as decoded tiles, the validator passing on their serialization, and 1.x loading the same tiles"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1797, CS-557, CS-1799, CS-1800, CS-1801, CS-1802, CS-1803, CS-1804, CS-1805]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 14, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- The gallery page CS-1754's check names draws an MVT source, a PMTiles archive, a PostGIS layer, a GeoParquet file, a GeoJSON file, a KML document and a CZML document as decoded tiles, styled, with picks returning source properties.
- The validator passes on their serialization, and the 1.x page loads the same tiles.
- The page meets the UI bar in AGENTS.md: both themes, 380 px, keyboard only, reduced motion, clean console.
