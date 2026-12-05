---
id: CS-1197
title: The route-center self-test checks each route kind on its first GPU use, not one fixed case
kind: work
state: planned
created: 2026-11-23
project: CS-17
needs: [CS-955]
touches: [packages/core/src/scene/world/**, packages/core/src/gpu/**, packages/core/src/profile/**, test/**]
---

> **Proposal.** Source: the Opus GPU review of CS-955 and its report, relayed by orch-11 with the merge decision CS-1196 (2026-11-24). Why: the self-test runs one fixed case (a geographic-to-geocentric route), and one case can't vouch for another route kind: on the Apple M2, `flatten` was off by up to 184 m while the fixed case was off by 0.75 m. Must land before any device takes the GPU path, and before CS-161. Size: small to medium. Decider: owner. Filed 2026-11-24.

## Done when

- The first GPU use of each route kind checks that kind's records against the CPU's float64 ones, and only a kind that passes takes the GPU path on that device.
- A failing kind keeps the CPU path and the device report names it.
- A test shows one kind passing and another failing on the same device, with the right path for each.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-473 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
