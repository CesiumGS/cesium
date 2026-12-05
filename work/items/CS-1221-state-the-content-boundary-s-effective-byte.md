---
id: CS-1221
title: State the content boundary's effective byte limits, and give budget refusals their own wording
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-1188]
---

> **Proposal.** Source: CS-1188's scoped Opus check, relayed by orch-11 (2026-11-24). Why now: the byte budgets now refuse real data (lines and polygons over about 11 million vertices, more than five float64 columns at the full row count), and "is longer than its bound" misleads. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `docs/design/trust-boundary.md` states each budget's effective limit in vertices, rows and columns.
- A budget refusal names the budget and the bytes asked for, with a test for each.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
