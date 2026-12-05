---
id: CS-1394
title: Terrain sampling's tile index is cached by a tree version
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1206]
---

> **Proposal.** Source: CS-1206's fix round (the viewer-input interface), relayed by orch-11 on 2026-11-25. Why now: terrain sampling rebuilds its tile index from every tile the tree has ever created on each call, an O(tree) walk on the main thread that grows with the session. Nothing calls it per tile load yet; this must land before anything does. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Terrain sampling's tile index is cached and rebuilt only when the tree's version changes (tested: two calls without a tree change walk the tree once).

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
