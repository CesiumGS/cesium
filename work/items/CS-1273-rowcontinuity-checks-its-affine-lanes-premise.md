---
id: CS-1273
title: RowContinuity checks its affine-lanes premise, or says it only samples
kind: work
state: planned
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review, relayed by orch-11 (2026-11-24). Why: `RowContinuity` (`tableWindow.ts`) probes three points, which bound the gap between them only for a function that is affine in the lanes other than the key. Otherwise the probes sample rather than check. Today only the corridor declares `continuousRows`, and `CurvilinearSpec` is internal. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A `continuousRows` declaration is refused unless the function's second derivative in the lanes other than the key is structurally zero, with a test that a nonaffine function is refused.
- If that check isn't feasible, `RowContinuity`'s documentation says that the probes sample, and under what premise they bound.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-473 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
