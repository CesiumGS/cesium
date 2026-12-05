---
id: CS-1325
title: cesium-runtime's private tree grows constant-bounded loops, the item rate and the strings collision needs
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-1324, CS-1435, CS-1643, CS-1853]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.10, its item RI), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: label collision runs as a runtime compute kernel (Q4: "Yes, a runtime GPU kernel (Recommended)"), and the tree will have no bounded loops, item rate or kernel stage at first. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- cesium-runtime's private tree (CS-1435) gains loops bounded by a constant, the item rate, and the string handling collision needs, each with readback tests and the column evaluator.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the tree grows these, not a public IR crate; it needs CS-1435 instead of CS-1208, and F3 once filed.

Planned on 2026-11-29 for CS-1650 (cesium-runtime prepares vector content, alpha.1), on the owner's word.

## Note (2026-12-05, held for CS-1793)

Waits for CS-1793's decisions (renderer-agnostic output, with hooks for viewers to make their own kernels), on the owner's word ("Yes, that order"). It is rescoped to the answer before it starts.

## Note (2026-12-05, the styling pipeline)

It waits on CS-1853 (the styling pipeline design, the owner 2026-12-05): its plan-format clause moves there, and it's rescoped to that design before it starts.

## Note (2026-12-05, rescoped by CS-1853)

Rescoped by CS-1853's design (`docs/design/styling-pipeline.md`, section 12). No kernel is written from a style (CS-1857), so the clause on the tree's WGSL writer is dropped. The plan-format clause moves to CS-1908 (the program format and its validator), which needs this item for the loops and the item rate. CS-1328 needs it for the strings. It no longer needs CS-1793.
