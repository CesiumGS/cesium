---
id: CS-617
title: 2.0 splits into scoped packages, released in lockstep, with cesium@2 as the umbrella
kind: work
state: done
created: 2026-11-17
project: CS-615
needs: [CS-616, CS-834, CS-835]
claimed_by: orch-11-CS-617
---

## Done when

- No published package, build or bundle contains Open CASCADE, and a build check refuses it, as `scripts/build/vitePluginSkyPack.ts` refuses a sky pack. Examples load it only from the setup store.

- Each first-party part is a scoped package at one shared version, and `cesium@2` depends on the standard set and re-exports it.
- The module seams and `test/importBoundary.test.ts` draw the package lines.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

CS-310 (Open CASCADE's licence) left this item's needs on 2026-11-30. The owner, 2026-11-30: "for cs-310, let's assume that we can't ship open cascade (but we can still pull it in from setup for the example gallery)".
