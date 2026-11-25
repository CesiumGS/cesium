---
id: CS-1371
title: Dyno's reuse key includes a scene's skip field
kind: work
state: proposed
created: 2026-11-25
project: CS-199
needs: [CS-1174]
---

> **Proposal.** Source: CS-1174's review (Dyno skips milk-truck-fleet in the uncapped orbit), relayed by orch-11 on 2026-11-25. Why now: Dyno's reuse key ignores a scene's skip field (`reuse.mjs`, `sceneKey`), so a changed skip can reuse a stale result. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A scene's skip field is part of its reuse key, and changing it stops reuse (tested).
