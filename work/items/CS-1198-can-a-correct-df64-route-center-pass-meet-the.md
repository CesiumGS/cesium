---
id: CS-1198
title: Can a correct df64 route-center pass meet the 1e-7 m bound on any GPU? Settle it before CS-161
kind: work
state: planned
created: 2026-11-23
project: CS-17
needs: [CS-955, CS-1199]
touches: [packages/core/src/transform/**, docs/design/transform-graph.md]
---

> **Proposal.** Source: the Opus GPU review of CS-955 and its report, relayed by orch-11 with the merge decision CS-1196 (2026-11-24). Why: on the Apple M2 the pass misses the stated 1e-7 m bound by millions of times because relaxed math folds the df64 sums. Before CS-161 puts every draw's center constants on the GPU, we need to know whether a correct pass (for example integer arithmetic, or Slang's precise mode) can meet 1e-7 m at all, or whether the bound or the design must change. Size: medium (a study). Decider: owner. Filed 2026-11-24.

## Done when

- A written answer in `docs/design/transform-graph.md`: whether a df64 or integer route-center pass can keep 1e-7 m at the Earth's surface on WebGPU, with the arithmetic it needs and the evidence (a Lab run or a derivation).
- If it can't, the options for CS-161 (a looser stated bound, the CPU path, another representation) go to the owner as a decision item.
- No accuracy is claimed past what the evidence shows.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-473 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
