---
id: CS-1207
title: A generated batch in the draw-arguments seam
kind: work
state: planned
created: 2026-11-23
project: CS-10
needs: [CS-1793]
touches: [packages/core/src/**, test/seams.test.ts, packages/core/DESIGN.md]
---

> **Proposal.** Source: `docs/design/styling-runtime.md` (CS-1146, merged a2f2493930), section 13's list, relayed by orch-11 (2026-11-24). Why now: the public API and the seams freeze at beta.1 (CS-531), and the note's section 11 names this as one of four shapes 2.0 must reserve before then; none of the runtime needs to exist. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- The draw-arguments seam admits a generated batch: sized from a declared constant bound, with its item count written by a GPU kernel, not only by the cull.
- Generated geometry enters only through `DrawArguments`; `test/seams.test.ts` still fails on any bypass.
- The kernel that writes the count follows the GPU safety rules: loops bounded by a constant, indices clamped.

## Note (2026-12-05, committed)

Committed into CS-1650 on the owner's word ("Apply that plan"), triaging waiting proposals. It waits on CS-1793 (renderer-agnostic output with viewer hooks), which decides whether GPU-generated batches reach the draw-arguments seam.

## Note (2026-12-05, CS-1853)

CS-1853's design answers the question this item waited on: the runtime's GPU executor (CS-1910) writes the shape buffers and their counts, and 2.0 draws them through the draw-arguments seam (CS-1913, which needs this item). The kernel that writes the count is the runtime's, not 2.0's.
