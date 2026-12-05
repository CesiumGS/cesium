---
id: CS-1328
title: The label collision stage's specification, data layouts, CPU form as runtime jobs and reference vectors
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-1853, CS-1326, CS-1325, CS-1907]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.13, its item RG), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: WebGL 2 has no compute, so collision there runs on the CPU (CS-1135). Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The collision stage is specified once by cesium-runtime: its meaning, data layouts and reference vectors.
- Its CPU form runs as runtime jobs, one tick behind (the CPU path's, used on WebGL 2), and passes the reference vectors.

Planned on 2026-11-29 for CS-1634 (vectors on WebGL 2), from the owner's answer to CS-1258: WebGL 2 draws every content kind in alpha.1.

## Note (2026-12-05, the styling pipeline)

Rescoped by CS-1851: the runtime's collision stage, its data layouts, its CPU form and its reference vectors. It joins alpha.1's CS-1650 chain. It waits on CS-1853 and no longer needs CS-1327.

## Note (2026-12-05, rescoped by CS-1853)

Rescoped by CS-1853's design (`docs/design/styling-pipeline.md`, section 12). Needs CS-1853, CS-1326, CS-1325 (the strings) and CS-1907 (the stage catalog). It stays in CS-1650's chain, and CS-1327's GPU kernel is checked against its reference vectors.
