---
id: CS-1082
title: Clamp every data-derived buffer index outside loops, and extend unclampedIndices to every entry point
kind: work
state: planned
created: 2026-11-22
project: CS-8
needs: [CS-971]
---

> **Proposal.** Source: CS-971's executor and its GPU-safety review (2026-11-22). Why: 129 indices read from data are unclamped outside loops, across 12 kernels: the draw-record, transform, material, item, batch, job and argument tables. WebGPU's robust buffer access keeps them memory-safe, but a bad record can still produce wrong output. AGENTS.md says to clamp every buffer index. This replaces the executor's earlier proposal for the surface vertex pull and draw-record reads. Size: medium. Decider: owner. Filed 2026-11-22.

## Done when

- Every buffer index read from data is clamped, in and outside loops, in every kernel under `packages/core/src/**/*.slang`.
- `unclampedIndices` in `test/boundedLoops.test.ts` covers every entry point, and fails on a planted unclamped index.
- `npm run shaders:check` passes. The Metal output of each changed kernel is read with `scripts/dumpMsl.mjs` before its first browser run, and parity shows no pixel moved.
- Two more from CS-971's review: close the gaps in the bounded-loop test, where four loops that never end would pass, and clamp the unclamped writes in `curvilinearFitGpu` (lines 330 to 357), which sit outside loops.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
