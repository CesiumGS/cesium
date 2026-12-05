---
id: CS-1431
title: A support-report entry for imagery capacity
kind: work
state: planned
created: 2026-11-25
project: CS-8
needs: [CS-507, CS-102]
---

> **Proposal.** Source: CS-507's report, relayed by orch-11 on 2026-11-25. Why now: CS-507 left imagery capacity out of the support report because the entry adds a field to the public `SupportReport` type, an owner path (`api/surface.txt`). Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The support report has an entry for imagery capacity, with `api/surface.txt` and the changeset updated, and a test of the entry.

## Note (2026-12-05, committed)

Committed into CS-466 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
