---
id: CS-1240
title: Dyno runs that record every tick use the frame-jump script
kind: work
state: planned
created: 2026-11-24
project: CS-14
needs: [CS-127]
---

> **Proposal.** Source: CS-29's report, from CS-127, relayed by orch-11 (2026-11-24). Why now: the frame-jump script exists but no Dyno run uses it. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- Dyno runs that record every tick run the frame-jump script and report its result, with the measuring milestone.

## Note (2026-12-05, committed)

Committed into CS-472 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
