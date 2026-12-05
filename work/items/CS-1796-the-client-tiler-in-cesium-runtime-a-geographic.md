---
id: CS-1796
title: "The client tiler in cesium-runtime: a geographic tile tree for untiled sources, clipping with a buffer, simplification per level, and overzoom past a tiled source's last level"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 3, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- A geographic tile tree for untiled sources, from 2.0's quadtree as an explicit root, and explicit trees for Web Mercator sources.
- Clipping with a buffer, simplification per level, dropping small features per level, and overzoom past a tiled source's last level.
- Tests on recorded data: tile edges match, features don't vanish between levels, and overzoomed tiles match their parent's clipped content.
