---
id: CS-1371
title: Dyno's reuse key includes a scene's skip field
kind: work
state: planned
created: 2026-11-25
project: CS-199
needs: [CS-1174]
---

> **Proposal.** Source: CS-1174's review (Dyno skips milk-truck-fleet in the uncapped orbit), relayed by orch-11 on 2026-11-25. Why now: Dyno's reuse key ignores a scene's skip field (`reuse.mjs`, `sceneKey`), so a changed skip can reuse a stale result. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A scene's skip field is part of its reuse key, and changing it stops reuse (tested).

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
