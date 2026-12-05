---
id: CS-1441
title: SceneItem exposes the id given to World.add, read-only
kind: work
state: planned
created: 2026-11-25
project: CS-191
---

> **Proposal.** Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: a host can't find its own items again. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- `SceneItem` has a public, read-only `id`: the `id` option given to `World.add`. A host can find its items in `World.items` by it. `api/surface.txt` is updated.

## Note (2026-11-29)

A second host application asks for this: its tests read an item's key from a pick's `key.item`. The picking design (CS-1503) carries the host's key on each item, and this item follows it.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
