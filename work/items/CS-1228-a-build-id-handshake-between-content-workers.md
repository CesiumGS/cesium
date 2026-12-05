---
id: CS-1228
title: A build-ID handshake between content workers and their pool
kind: work
state: planned
created: 2026-11-24
project: CS-199
needs: [CS-969]
---

> **Proposal.** Source: CS-363's and CS-914's reviews, relayed by orch-11 (2026-11-24). Why now: a worker script cached from an older build can run against a newer pool and fail in ways that are hard to trace. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A worker reports its build ID on start, and the pool refuses a worker from another build with a named error, with a test.

## Note (2026-12-05, committed)

Committed into CS-462 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
