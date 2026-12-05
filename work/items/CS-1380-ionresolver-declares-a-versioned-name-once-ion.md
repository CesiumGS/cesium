---
id: CS-1380
title: IonResolver declares a versioned name once ion exposes an asset version
kind: work
state: proposed
created: 2026-11-25
project: CS-191
needs: [CS-269]
---

> **Proposal.** Source: CS-269's report, relayed by orch-11 on 2026-11-25. Why now: `IonResolver` can't declare a versioned name today, because ion exposes no asset version. Waits on: ion exposing an asset version. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Once ion exposes an asset version, `IonResolver` declares a versioned name for each asset, so a new version of the data is a new content name (tested with a fake ion response).

## Note (2026-12-05, held)

Kept as a proposal on the owner's word ("Apply that plan"): it waits on the ion team exposing asset versions.
