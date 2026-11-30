---
id: CS-276
title: "Point clouds: glTF points and `pnts`, compute rendering with eye-dome lighting"
kind: work
state: planned
created: 2026-11-13
project: CS-191
needs: [CS-275, CS-552, CS-848]
---

## Done when

glTF `POINTS` primitives with per-point features and metadata, and 1.x's `pnts`, draw (today they are skipped), with two-pass compute rendering and eye-dome lighting.

Detail: `docs/history/m5-and-m6.md`; `docs/design/lidar-example.md`, "Engine gaps found while sketching".

Needs CS-848 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The first-party point pipeline is named as a user of the public render-feature slots, and a WebGL 2 half uses the same contract.
