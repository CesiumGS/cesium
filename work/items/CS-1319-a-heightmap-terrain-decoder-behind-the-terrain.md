---
id: CS-1319
title: A heightmap terrain decoder behind the terrain seam, so OGC API Coverages and other grid-of-heights providers draw
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-810]
---

> **Proposal.** Source: CS-810's report (the imagery and terrain provider seam carries any tiling scheme, renewable credentials and per-tile credits), relayed by orch-11 on 2026-11-24. Why now: the provider contract has heightmap tiles, but `TerrainSource` refuses them until a decoder exists, so OGC API Coverages and other providers of grids of heights can't draw. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- A heightmap decoder runs as a job type behind the terrain seam, and turns a grid of heights (its size, its tile's extent, its height scale and offset, its no-data value) into terrain meshes with skirts, as quantized mesh does.
- `TerrainSource` accepts heightmap tiles through it, instead of refusing them.
- Tests decode a small grid in Node and check heights at known points, edges shared with the neighbors, and no-data handling.
- The handbook tab that lists terrain formats names heightmaps.

## Note (2026-12-04, cesium-runtime)

CS-1755, the design for cesium-runtime reading outside sources on the client, now covers imagery, terrain and catalog sources, on the owner's word. It says where this proposal goes.

## Note (2026-12-05, CS-1755's answers)

Under the owner's answer on CS-1790 (C, staged), this becomes the height-grid job in cesium-runtime: heights, extent, scale, offset and no-data in; a terrain mesh with skirts out; heightmap-1.0 first. It stays a proposal until the owner commits it.

## Note (2026-12-05, committed)

Committed into CS-668 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.

## Note (2026-12-05, CS-1649's design)

Already the height-grid job in cesium-runtime under CS-1790's answer. CS-1662's terrain part (the design's build item 7) takes its output into the tile pipeline. Its needs are unchanged. Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
