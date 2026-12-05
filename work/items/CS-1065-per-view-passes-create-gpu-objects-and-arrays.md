---
id: CS-1065
title: Per-view passes create GPU objects and arrays every tick; the zero-allocation target isn't measured
kind: work
state: planned
created: 2026-11-22
project: CS-195
---

> **Proposal.** Source: an outside review of performance (2026-11-22), finding F10. Severity: Minor. Land before: 2.0.0. **Items:** CS-463, CS-329. Decider: owner.

## Done when

- Pool the GPU objects and arrays the per-view passes create every tick, per view frame, as `pickReadback` already is. Put bytes allocated per steady tick in the suite's alert metrics.
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
