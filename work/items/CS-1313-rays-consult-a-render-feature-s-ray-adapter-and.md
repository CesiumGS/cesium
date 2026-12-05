---
id: CS-1313
title: Rays consult a render feature's ray adapter, and skip a feature that declares rays skipped
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-848]
---

> **Proposal.** Source: CS-848's report (render features: passes in named slots, declared for picks, rays and shadows), which came back partial, relayed by orch-11 on 2026-11-24. Why now: CS-848's features declare how they answer rays, but rays ignore the declaration today. Related: CS-1285 (each content declares, per kind of query, whether it answers). Size: small to medium. Decider: owner. Filed 2026-11-24.

## Done when

- A ray consults a render feature's ray adapter when the feature declares one, and skips a feature that declares rays skipped.
- A feature that declares neither is refused at registration, as CS-848 does for missing declarations.
- Tests on the fake device cover a feature with an adapter, a skipped feature and a refused one.

## Note (2026-12-05, committed)

Committed into CS-535 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
