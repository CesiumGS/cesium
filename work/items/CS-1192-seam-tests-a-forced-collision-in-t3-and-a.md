---
id: CS-1192
title: "Seam tests: a forced collision in T3, and a samples variant T2 can fail"
kind: work
state: planned
created: 2026-11-23
project: CS-191
needs: [CS-847]
---

> **Proposal.** Source: CS-847's round reviews (2026-11-24). Why: T3 never forces a key collision, and T2 has no samples variant it can fail, so both can pass while the property they name is broken. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- T3 forces a collision and shows the seam keeps the two entries apart.
- T2 gains a samples variant, with a mutation that makes it fail.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
