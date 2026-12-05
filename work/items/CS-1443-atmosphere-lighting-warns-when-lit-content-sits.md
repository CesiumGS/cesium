---
id: CS-1443
title: Atmosphere lighting warns when lit content sits far below the surface
kind: work
state: done
created: 2026-11-25
project: CS-192
claimed_by: orch-11-CS-1443
---

> **Proposal.** Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: content placed in raw engineering coordinates near the Earth's center is lit black under atmosphere lighting, with no warning. That is physically expected, but it leaves the host guessing. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- `ViewLighting`'s "atmosphere" docs say so, and the engine reports it once through `Engine.errors` (or a support notice) when lit content sits far below the surface, naming the likely cause: unplaced coordinates.

## Note (2026-12-05, committed)

Committed into CS-466 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all three (Recommended)".
