---
id: CS-1442
title: A pick with nothing under the pixel resolves while the on-demand loop is idle
kind: work
state: proposed
created: 2026-11-25
project: CS-191
---

> **Proposal.** Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: a pick may never resolve. Unconfirmed: the host saw one hang after picks with nothing under the pixel while the on-demand loop was idle. Related: CS-1064 (picks are served one a tick, from unbounded queues). Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- A pick with nothing under the pixel resolves to `undefined` within a few ticks, even when the on-demand loop is idle, as its doc says. A test reproduces the idle case, or the item records that it can't.
