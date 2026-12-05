---
id: CS-1301
title: "A wider noise test places DYNO_QUIET_BACKGROUND and DYNO_QUIET_GPU: more background levels and cold-start runs"
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-1179]
---

> **Proposal.** Source: CS-1179's report (Dyno's quiet rule), relayed by orch-11's report audit (2026-11-24). Why now: the noise test behind DYNO_QUIET_BACKGROUND and DYNO_QUIET_GPU used few background levels and no cold-start runs, so the bars are placed on thin evidence. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A noise test with more background levels, and with cold-start runs as well as warm ones, places DYNO_QUIET_BACKGROUND and DYNO_QUIET_GPU.
- The bars change only if the data supports it, and the run IDs are cited where the bars are set.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
