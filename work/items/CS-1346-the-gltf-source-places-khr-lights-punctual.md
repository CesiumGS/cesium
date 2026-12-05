---
id: CS-1346
title: The gltf source places KHR_lights_punctual lights per content item
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-556]
---

> **Proposal.** Source: CS-556's report (glTF files load through the content-source seam), relayed by orch-11 on 2026-11-25. Why now: the gltf kind loads models through the seam but drops their lights. Unblocks: lit glTF scenes opened by URL. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The gltf source reads `KHR_lights_punctual` and places each light with its content item, in the item's placement, through the engine's light list.
- A fixture with point, spot and directional lights draws at its parity baseline, and closing the item removes its lights (tested).

## Note (2026-12-05, committed)

Committed into CS-498 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
