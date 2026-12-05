---
id: CS-1350
title: dyno device show and Trends say on which date the hardware changed
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-733]
---

> **Proposal.** Source: CS-733's report, relayed by orch-11 on 2026-11-25. Why now: runs record `hardwareChanged`, but nothing reads it back. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- `dyno device show` and Trends say on which date a device's hardware changed, and Trends marks the date on the device's series (tested).

## Note (2026-12-05, committed)

Committed into CS-481 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
