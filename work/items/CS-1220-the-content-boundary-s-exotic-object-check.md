---
id: CS-1220
title: The content boundary's exotic-object check costs about 100 times the old copy per class instance
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-1188]
---

> **Proposal.** Source: CS-1188's scoped Opus check after its fix round, relayed by orch-11 (2026-11-24). Why now: a careless source could block the main thread for minutes while staying within its bounds. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The exotic-object check costs about what the copy did before CS-1188 (about 3.5 µs per class-instance node, against about 350 µs now), measured in Dyno.
- It checks only intrinsic exotic prototypes, or caches its verdict per prototype; a test shows a hostile prototype is still refused.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
