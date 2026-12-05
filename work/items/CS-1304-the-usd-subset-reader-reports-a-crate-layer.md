---
id: CS-1304
title: The USD subset reader reports a crate layer whose sections don't decompress
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-914]
---

> **Proposal.** Source: CS-914's report (OpenUSD in WebAssembly as a test oracle), relayed by orch-11's report audit (2026-11-24). Why now: a crate layer whose sections don't decompress isn't reported today. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The subset reader reports a crate layer whose sections don't decompress, by name, instead of failing without a reason.
- A fixture with a corrupt section is refused, and the oracle agrees.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
