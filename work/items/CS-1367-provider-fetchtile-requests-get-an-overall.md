---
id: CS-1367
title: Provider fetchTile requests get an overall deadline
kind: work
state: planned
created: 2026-11-25
project: CS-16
needs: [CS-145, CS-810]
---

> **Proposal.** Source: CS-145's review (the fetch layer), relayed by orch-11 on 2026-11-25. Why now: CS-810's `fetchTile` races only the cancel, so a hung provider holds its tile until it's deselected. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Provider `fetchTile` requests get an overall deadline from the fetch layer's timers, and a timed-out tile reports a structured failure and can be retried (tested with a provider that never answers).

## Note (2026-12-05, committed)

Committed into CS-458 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
