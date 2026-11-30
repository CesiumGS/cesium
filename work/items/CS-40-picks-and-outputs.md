---
id: CS-40
title: Picks and outputs
kind: work
state: planned
created: 2026-11-13
project: CS-9
needs: [CS-36]
touches: [packages/next/src/render/webgl2/**]
---

The first half of the old milestone "picks, outputs and user code": picks and outputs on the WebGL 2 renderer. Needs CS-36. Its second half, user code, is CS-41, split out because only that half waits for the WGSL validation (CS-58) and the API surface (CS-61).

## Done when

Output rows within tolerance. `customShader` hook rows within tolerance for every hook the engine accepts. Refused hooks report the same diagnostic on both renderers.

> **Narrowed** on 2026-11-29: the pick half moved to CS-1581 (picking on WebGL 2 through the pick query service), from CS-1503's round 2.

## Plan

`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, its milestone table.
