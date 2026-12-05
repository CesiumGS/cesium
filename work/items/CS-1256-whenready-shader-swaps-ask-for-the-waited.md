---
id: CS-1256
title: `whenReady` shader swaps ask for the waited pipelines first and wait only on what the content draws
kind: work
state: planned
created: 2026-11-24
project: CS-11
needs: [CS-71]
---

> **Proposal.** Source: CS-71's review, relayed by orch-11 (2026-11-24). Why now: routed pipelines compile one at a time, so warm pipelines asked first delay the swap; and a failure in a pipeline the content never draws can abandon a valid swap. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A `whenReady` swap asks for the pipelines it waits on before the warm ones, with a test on the order.
- The wait set holds only what the content draws: blended ghost keys through `isBlendedGhost`, and clipped keys only where the content is clipped. A test shows a failure in an undrawn pipeline leaves the swap valid.
- `hold(undefined)` is guarded, checked again when CS-972 merges.

## Note (2026-12-05, committed)

Committed into CS-476 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
