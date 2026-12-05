---
id: CS-1332
title: The vector path as a render feature in CS-848's slots
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-261, CS-848, CS-972]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.5, its item VR), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: CS-848 gives modules named slots with declared picks, rays and shadows; the vector path should draw through them, not beside them. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- The vector path registers its passes in CS-848's slots: `opaque`, `translucent`, `overlay` (after tone mapping, as the owner answered), and `ground` once draping lands.
- It declares per kind that it writes IDs, gives a ray adapter (strokes and fills) and casts shadows (opaque 3D fills only), and the test that refuses a feature with no declarations passes.
- Its context reaches the GPU only through the seams (CS-972), and the seams' bypass tests cover it.
- Records take CS-1118's draw layers once that item lands.

## Note (2026-12-05, committed)

Committed into CS-499 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
