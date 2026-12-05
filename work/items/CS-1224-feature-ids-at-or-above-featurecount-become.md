---
id: CS-1224
title: Feature IDs at or above featureCount become NULL_FEATURE, and the shader clamps the row
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-969]
---

> **Proposal.** Source: CS-969's review (content worker limits and watchdog), relayed by orch-11 (2026-11-24). Why now: an out-of-range feature ID reads past the feature table today. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The worker maps any feature ID at or above `featureCount` to `NULL_FEATURE`, with a test.
- The shader clamps the feature row it reads, per the GPU safety rules, with a test.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
