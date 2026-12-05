---
id: CS-1328
title: The WebGL 2 CPU form of label collision, as runtime jobs
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-1853]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.13, its item RG), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: WebGL 2 has no compute, so collision there runs on the CPU (CS-1135). Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The CPU form of the collision kernel runs as runtime jobs, one tick behind, and agrees with the GPU kernel to a stated bound on a shared fixture.

Planned on 2026-11-29 for CS-1634 (vectors on WebGL 2), from the owner's answer to CS-1258: WebGL 2 draws every content kind in alpha.1.

## Note (2026-12-05, the styling pipeline)

Rescoped by CS-1851: the runtime's collision stage, its data layouts, its CPU form and its reference vectors. It joins alpha.1's CS-1650 chain. It waits on CS-1853 and no longer needs CS-1327.
