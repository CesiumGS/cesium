---
id: CS-165
title: Track down the runaway at α 1 under a steep warp
kind: work
state: done
created: 2026-11-13
project: CS-17
claimed_by: orch-11-CS-165
---

Owner, 2026-11-13: valley ×10 at α 1 reached 9,546 terrain tiles and 23,512 imagery requests, still rising after 120 s. The default α 0.3 is decided; this finds why α 1 doesn't settle.

## Plan

`docs/superpowers/plans/2026-11-12-transform-graph.md`, its milestone table.

## Found (2026-11-24)

Terrain selection converges at α 1; the imagery doesn't. Every drawn terrain tile needs its own imagery slice, and the slices are layers of one texture array, at most the device's `maxTextureArrayLayers` (2,048 on this Mac). Valley ×10 at α 1 stopped at 10,533 terrain tiles but needed 11,406 slices; ×4 at α 1 stopped at 2,097 tiles and needed about 2,330. Past the ceiling the imagery layer keeps fetching tiles it already fetched. The details and the numbers are in the plan's note on α = 1 (`docs/superpowers/plans/2026-11-12-transform-graph.md`). What should give at the ceiling is the owner's call.
