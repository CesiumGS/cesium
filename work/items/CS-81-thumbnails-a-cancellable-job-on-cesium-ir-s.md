---
id: CS-81
title: Thumbnails (a cancelable job that draws each node's WGSL preview on the GPU) and picks
kind: work
state: planned
created: 2026-11-13
project: CS-11
needs: [CS-80, CS-1459]
touches: [packages/next/examples/materialx-graph/**]
---

Thumbnails, as a cancelable job that draws each node's WGSL preview on the GPU, and picks. Needs CS-80.

## Plan

`docs/superpowers/plans/2026-11-13-materialx-live-graph.md`, its milestone table.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): thumbnails draw each node's WGSL on the GPU instead of running an IR evaluator.
