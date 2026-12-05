---
id: CS-1285
title: Each content declares, per kind of query (picks, rays, snaps), whether it answers
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-848, CS-102]
---

> **Proposal.** Source: a host application's interaction design, relayed on 2026-11-24. The host is moving to one content-neutral interaction model: every content in a view is a source with declared capabilities, any feature is addressable as (content name, key), and one locate pipeline serves every tool. Related, already filed: CS-813 (render products), CS-338 (per-element overrides), CS-1116 (feature mask) and CS-669 (drill picks). Why now: a host must never meet a silent refusal. CS-848's design declares picks, rays and shadows for render features, but not snaps, and not for every content. Size: small to medium. Decider: owner. Filed 2026-11-24.

## Done when

- Every content declares, per kind of query (picks, rays, snaps, and region reads once CS-813 has them), whether it answers, and with what accuracy.
- A host can read those declarations before it asks.
- A query that a content doesn't answer returns an explicit refusal naming the content and the reason, never an empty result.
- Tests cover one content that answers and one that refuses each kind.

## Note (2026-12-05, committed)

Committed into CS-819 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
