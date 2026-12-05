---
id: CS-1366
title: The shipped Viewer shows the globe's attributions from every provider
kind: work
state: planned
created: 2026-11-25
project: CS-191
needs: [CS-810]
---

> **Proposal.** Source: CS-810's scoped check (the imagery and terrain provider seam), relayed by orch-11 on 2026-11-25. Why now: the shipped Viewer reads only ion's attributions (`packages/ui`, `Viewer.ts:1040`, `viewerGlobe.ts:91-117`), so other providers' credits don't show. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The Viewer shows the globe's attributions from every provider, through the per-tile credits the seam carries (tested with two providers).

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
