---
id: CS-1808
title: LERC decoding in cesium-runtime, for ArcGIS ImageServer and elevation
kind: work
state: planned
created: 2026-12-04
project: CS-191
needs: [CS-1790, CS-811]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 17, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- LERC decoding in cesium-runtime, for ArcGIS ImageServer and elevation, built the way CS-811 decides for Basis and Draco.
- Tests on recorded tiles, with hostile inputs refused within stated limits.
