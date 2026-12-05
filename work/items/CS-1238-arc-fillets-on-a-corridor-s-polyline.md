---
id: CS-1238
title: Arc fillets on a corridor's polyline
kind: work
state: planned
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review; the plan has it, and no item covers it, relayed by orch-11 (2026-11-24). Why now: without fillets the offset map jumps at corners, which is why the search can't count as a kink for the road. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- A corridor's polyline has arc fillets at its corners, the offset map is continuous through them, and a test shows no jump.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-473 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
