---
id: CS-908
title: Gaussian splats from USD's ParticleField into the splat render feature
kind: work
state: planned
created: 2026-11-22
project: CS-191
needs: [CS-277, CS-901, CS-559]
---

> **Proposal.** Source: `docs/design/simready-and-usd.md` (CS-833). Why: SimReady's NuRec profile and one sample put Gaussian splats in USD. It needs the splat render feature (CS-277) and the reader (CS-901). Size: medium. Decider: owner. Filed 2026-11-22.

## Done when

- A USD source writes ParticleField splats as rows of the registered splat render feature (CS-848's render features), so the splat renderer draws them.
- They are picked by CS-832's rule for opacity 0.5.

## Note (2026-12-05, committed)

Committed into CS-1766 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
