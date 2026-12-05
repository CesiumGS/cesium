---
id: CS-1372
title: A skipped scenario shows as not run in the run table, beside CS-1152's rows
kind: work
state: planned
created: 2026-11-25
project: CS-199
needs: [CS-1174, CS-1152]
---

> **Proposal.** Source: CS-1174's review, relayed by orch-11 on 2026-11-25. Why now: a skipped scenario has no row of its own in the run table, and `skipped` clashes with CS-1152's name. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A skipped scenario shows as "not run" in the run table, beside CS-1152's rows, with no name clash (tested).

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
