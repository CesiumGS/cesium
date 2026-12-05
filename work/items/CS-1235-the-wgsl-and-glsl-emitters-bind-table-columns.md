---
id: CS-1235
title: The route compiler's WGSL and GLSL emitters bind table columns and emit a bounded search
kind: work
state: planned
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review, relayed by orch-11 (2026-11-24). Why now: CS-56 adds the column type and the search to the IR; the emitters don't produce them yet. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- The route compiler's WGSL and GLSL emitters bind table columns, and emit a search bounded by a constant, with every index clamped.
- The df64 center pass searches (hi, lo) copies of a column.
- Readback tests cover both emitters. No conformance vectors.

## Note (2026-11-29, the WGSL restructure)

Rescoped and re-homed from CS-10 to CS-17 by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, with readback tests instead of conformance vectors.

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
