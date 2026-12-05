---
id: CS-1305
title: CS-913's named composition fixtures checked by the OpenUSD oracle
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-914]
---

> **Proposal.** Source: CS-914's report (OpenUSD in WebAssembly as a test oracle), relayed by orch-11's report audit (2026-11-24). Why now: CS-913's named composition fixtures are checked only against expected values written by hand; the oracle can check them against OpenUSD. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- Each of CS-913's named composition fixtures is also checked by the OpenUSD oracle.
- Any disagreement is fixed or recorded with its reason.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
