---
id: CS-1007
title: Tile becomes a table a worker can read, not an exported object tree (CS-1002)
kind: work
state: planned
created: 2026-11-22
project: CS-195
needs: [CS-1002]
---

> **Committed by the owner (2026-11-22), through CS-1002: before beta.1's freeze if the plan allows, otherwise `Tile` ships experimental.** Source: an outside review of performance (2026-11-22).

## Done when

- Tiles are held in a table that a worker can read and selection can run over off the main thread (CS-98). `Tile` is no longer an exported object tree, or it's marked experimental if the freeze comes first.
- `api/surface.txt` shows the change, and a test runs selection over the table in a worker.

## Note (2026-12-05, after CS-464)

CS-464 was dropped under CS-1840 (10.7 A). This item now sits in CS-1651, where the tile pipeline moves into cesium-runtime.
