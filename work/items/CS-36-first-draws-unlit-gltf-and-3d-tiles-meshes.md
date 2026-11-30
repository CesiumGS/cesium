---
id: CS-36
title: First draws, unlit (glTF and 3D Tiles meshes)
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-32, CS-34, CS-35, CS-1258, CS-983]
touches: [packages/next/src/render/webgl2/**]
---

First draws, unlit (glTF and 3D Tiles meshes). Needs CS-32, CS-34 and CS-35.

## Done when

`models` and `tileset` unlit within tolerance. Selection identical

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.

Needs CS-983 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Its done-when says within tolerance on the Lab scenes; CS-983 defines the parity verdict (thresholds and no regression on the same renderer class).
