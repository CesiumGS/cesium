---
id: CS-912
title: Dyno's rough edges found by CS-611: a hang after a throwing suite, baseline IDs in studies, a port for suite run
kind: work
state: planned
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: CS-611's executor (CS-910). Why now: a throwing suite leaves `dyno lab` hanging, which ties up the gate overnight, as CS-814's leftover did for four and a half hours. Size: small. Decider: owner. Filed 2026-11-22.

## Done when

- `dyno lab` releases keepAwake and exits after a suite throws.
- Studies compare the resolved baseline ID, not the raw `--baseline` spec.
- `dyno suite run` takes a port option.

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
