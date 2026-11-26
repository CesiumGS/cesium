---
id: CS-1441
title: SceneItem exposes the id given to World.add, read-only
kind: work
state: proposed
created: 2026-11-25
project: CS-191
---

> **Proposal.** Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: a host can't find its own items again. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- `SceneItem` has a public, read-only `id`: the `id` option given to `World.add`. A host can find its items in `World.items` by it. `api/surface.txt` is updated.
