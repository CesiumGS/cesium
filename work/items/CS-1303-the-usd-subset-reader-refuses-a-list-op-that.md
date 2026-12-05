---
id: CS-1303
title: The USD subset reader refuses a list op that names the same item twice, as OpenUSD does
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-914]
---

> **Proposal.** Source: CS-914's report (OpenUSD in WebAssembly as a test oracle), relayed by orch-11's report audit (2026-11-24). Why now: the OpenUSD oracle refuses a list op that names the same item twice, and the subset reader accepts it. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The subset reader refuses a list op that names the same item twice, by name, as OpenUSD does.
- A fixture checked against the oracle shows both refuse it.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
