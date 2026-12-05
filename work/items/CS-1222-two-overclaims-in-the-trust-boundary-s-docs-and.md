---
id: CS-1222
title: Two overclaims in the trust boundary's docs, and a null-prototype Date copied as {}
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-1188]
---

> **Proposal.** Source: CS-1188's scoped Opus check, relayed by orch-11 (2026-11-24). Why now: the docs promise more than the code does. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `docs/design/trust-boundary.md` line 29 ("a record's prototype is never read") and `copyIn.ts` line 24 ("a refusal costs no copy") say what the code does.
- A Date with a null prototype is refused or copied as a Date, with a test.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
