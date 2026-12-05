---
id: CS-1351
title: Dyno's browser views and summaries read legacy runs through the device claim
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-733]
---

> **Proposal.** Source: CS-733's report, relayed by orch-11 on 2026-11-25. Why now: `runDevice` reads legacy runs through the device claim in Node, but the dev server and Dyno's runs don't use it yet. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Dyno's browser views and summaries read legacy runs through the device claim, the same way as Node does, and a legacy run shows the same device everywhere (tested).

## Note (2026-12-05, committed)

Committed into CS-722 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
