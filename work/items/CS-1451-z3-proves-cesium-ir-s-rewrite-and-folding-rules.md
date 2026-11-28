---
id: CS-1451
title: Z3 proves Cesium IR's rewrite and folding rules exact in binary64, in CI
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1449, CS-1459]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. The owner allowed Z3 in CI only ("All three in CI").

## Done when

- Z3 proves each rewrite and constant-folding rule exact in binary64, in CI, never in a build. A rule Z3 can't prove is refused, or marked with its stated bound.
- A planted wrong rule fails the job.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
