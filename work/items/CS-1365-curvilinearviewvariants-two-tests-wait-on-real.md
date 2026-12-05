---
id: CS-1365
title: "curvilinearViewVariants' two tests wait on real 5 ms timers and fail under load: drive them by the engine's clock or fake timers"
kind: work
state: planned
created: 2026-11-25
project: CS-17
---

> **Proposal.** Source: CS-443's review, and earlier reports from CS-921, CS-969, CS-971 and CS-1022, relayed by orch-11 on 2026-11-25. Why now: two tests in `test/curvilinearViewVariants.test.ts` ("draws an exaggeration for one view and the true place for the other" and "draws two different curvilinear edges") wait on real 5 ms timers and fail under load, on base commits too. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Both tests drive time by the engine's clock or fake timers, never real timers.
- Each passes 50 times in a row under a loaded machine, and a mutation that breaks the behavior fails it.

## Note (2026-12-05, committed)

Committed into CS-1646 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
