---
id: CS-1227
title: Jobs that share a hung content worker fail with it, and failed imagery and terrain tiles never retry
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-969]
---

> **Proposal.** Source: CS-969's Opus security review, relayed by orch-11 (2026-11-24). Why now: one bad tile fails its neighbors' jobs, and those tiles stay missing. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- When the watchdog ends a worker, only the job that hung fails; the others are requeued, with a test.
- Imagery and terrain tiles that failed with a worker are retried with a bounded backoff, with a test.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
