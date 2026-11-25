---
id: CS-1394
title: Terrain sampling's tile index is cached by a tree version
kind: work
state: proposed
created: 2026-11-25
project: CS-10
needs: [CS-1206]
---

> **Proposal.** Source: CS-1206's fix round (the viewer-input interface), relayed by orch-11 on 2026-11-25. Why now: terrain sampling rebuilds its tile index from every tile the tree has ever created on each call, an O(tree) walk on the main thread that grows with the session. Nothing calls it per tile load yet; this must land before anything does. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Terrain sampling's tile index is cached and rebuilt only when the tree's version changes (tested: two calls without a tree change walk the tree once).
