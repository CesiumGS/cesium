---
id: CS-279
title: More terrain and imagery providers, and several imagery layers on one globe
kind: work
state: planned
created: 2026-11-13
project: CS-191
needs: [CS-810, CS-1626, CS-1755, CS-1809]
tier_override: 1
---

## Done when

Providers chosen from demand, each an optional module (ArcGIS, WMS, WMTS, TMS imagery; other terrain formats; terrain as 3D Tiles), and a globe that takes more than one imagery layer.

Detail: `docs/design/ion-as-a-module.md`, "Two layers, not one"; `handbook/src/apiMap.ts`.

Committed by the owner's release plan on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`).

The owner, 2026-11-17: probably all of 1.x's terrain and imagery providers, each a module through one common interface into core.

Added 2026-11-24 from a host application's need, which the owner moved to tier 1 with CS-810, CS-661, CS-557, CS-558 and CS-656: Google's and Azure's 2D map tiles are among the providers, each with renewable credentials through CS-810's seam.

## Note (2026-11-29, the request path)

Needs the request path's implementation item, which CS-1617's design files; that need is added then.

## Note (2026-12-04, cesium-runtime)

Needs CS-1755 since 2026-12-04, on the owner's word ("Into the transcoding design"): the design for cesium-runtime reading outside sources on the client now covers imagery and terrain services. This item is rescoped to the owner's answer on that design before it starts, and stays in its release.

## Note (2026-12-05, CS-1755's answers)

Rescoped by the owner's answer on CS-1790 (C, staged): 2.0's imagery and terrain providers become thin source kinds over cesium-runtime's protocol jobs (CS-1809), with several imagery layers on one globe and the compositor staying here. Its done-when is rewritten to this before it starts.
