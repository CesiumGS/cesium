---
id: CS-1223
title: Tests for a change between read and copy, and for an honest maximal batch, at the content boundary
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-1188]
---

> **Proposal.** Source: CS-1188's scoped Opus check, relayed by orch-11 (2026-11-24). Why now: two cases the boundary handles have no test. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A test changes a source's value between the boundary's read and its copy, and shows the copy is what was checked.
- A test sends a batch at every bound's maximum and shows it is accepted whole.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
