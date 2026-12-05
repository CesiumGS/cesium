---
id: CS-1226
title: Draco's and meshopt's WebAssembly heaps grow before any check and never shrink
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-969, CS-811]
---

> **Proposal.** Source: CS-969's Opus security review, relayed by orch-11 (2026-11-24). Why now: a hostile tile can grow a decoder's heap past the worker's limit, and the memory is never returned. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- A decoder's output size is checked against the limits before its heap grows.
- A worker whose decoder heap passed a set size is recycled, with a test.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
