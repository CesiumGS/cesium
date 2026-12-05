---
id: CS-1302
title: dyno suite coldstart's quiet wait during a run reads foreground CPU, not all CPU
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-1179, CS-1127]
---

> **Proposal.** Source: CS-1179's report (Dyno's quiet rule), relayed by orch-11's report audit (2026-11-24). Why now: dyno suite coldstart's quiet wait during a run still reads all CPU, not foreground CPU like the new rule. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `dyno suite coldstart`'s quiet wait during a run reads foreground CPU per core, as the quiet rule does.
- A test shows background-priority load no longer holds the wait.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
