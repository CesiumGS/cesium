---
id: CS-1360
title: BENCH_MACHINE's alias check refuses an alias that holds the host or user name, as enroll's does
kind: work
state: planned
created: 2026-11-25
project: CS-389
needs: [CS-733]
---

> **Proposal.** Source: CS-733's fix round (each run records its device, configuration and state), relayed by orch-11 on 2026-11-25. Why now: `dyno device enroll` refuses an alias that holds the host or user name, but the `BENCH_MACHINE` alias path (`identity.mjs`, `machineAlias`) doesn't check it. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- An alias from `BENCH_MACHINE` is refused when it holds the host name or the user name, with the same check and message as enroll's (tested with hostile fixtures).

## Note (2026-12-05, committed)

Committed into CS-722 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
