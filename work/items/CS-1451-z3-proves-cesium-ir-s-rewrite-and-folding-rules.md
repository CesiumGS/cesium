---
id: CS-1451
title: Z3 proves the rewrite and folding rules of cesium-runtime's private tree exact in binary64, in CI
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1449, CS-1459, CS-1643]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. The owner allowed Z3 in CI only ("All three in CI").

## Done when

- Once the tree has rewrite and folding rules (F3), Z3 proves each one exact in binary64, in CI, never in a build. A rule Z3 can't prove is refused, or marked with its stated bound.
- A planted wrong rule fails the job.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): Z3 proves the tree's rules once it has them; back to proposed until then (CS-686). Decider: the owner.

## Note (2026-12-05, committed)

Committed into CS-1342 on the owner's word, triaging proposals: "Commit all four (Recommended)".
