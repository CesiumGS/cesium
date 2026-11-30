---
id: CS-1235
title: The route compiler's WGSL and GLSL emitters bind table columns and emit a bounded search
kind: work
state: proposed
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
