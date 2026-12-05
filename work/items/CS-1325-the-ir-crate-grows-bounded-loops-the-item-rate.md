---
id: CS-1325
title: cesium-runtime's private tree grows constant-bounded loops, the item rate and a GPU-kernel stage written as WGSL
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-1324, CS-1435, CS-1643, CS-1793, CS-1853]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.10, its item RI), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: label collision runs as a runtime compute kernel (Q4: "Yes, a runtime GPU kernel (Recommended)"), and the tree will have no bounded loops, item rate or kernel stage at first. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- cesium-runtime's private tree (CS-1435) gains loops bounded by a constant, the item rate, and the string handling collision needs, each with readback tests, the column evaluator and the tree's WGSL writer.
- A plan-format stage for a GPU kernel, shaped as styling-runtime.md's `GpuKernel` (reads, writes, `maxItems`, `dropped`), versioned with additive minors and refusal by name (section 8 there).
- The tree's WGSL writer writes the compute kernel with constant loop bounds and clamped indices by construction, and its tests run every output through the shader module's checks (`docs/design/wgsl-input.md`, section 4.1).

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the tree grows these, not a public IR crate; it needs CS-1435 instead of CS-1208, and F3 once filed.

Planned on 2026-11-29 for CS-1650 (cesium-runtime prepares vector content, alpha.1), on the owner's word.

## Note (2026-12-05, held for CS-1793)

Waits for CS-1793's decisions (renderer-agnostic output, with hooks for viewers to make their own kernels), on the owner's word ("Yes, that order"). It is rescoped to the answer before it starts.

## Note (2026-12-05, the styling pipeline)

It waits on CS-1853 (the styling pipeline design, the owner 2026-12-05): its plan-format clause moves there, and it's rescoped to that design before it starts.
