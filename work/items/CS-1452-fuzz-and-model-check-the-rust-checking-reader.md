---
id: CS-1452
title: Fuzz and model-check the Rust checking reader with cargo-fuzz and Kani, in CI
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1449, CS-1208, CS-1459]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. The owner allowed Kani and cargo-fuzz in CI only, with nightly Rust for the fuzz job ("All three in CI").

## Done when

- cargo-fuzz fuzzes the Rust checking reader in CI, seeded from the conformance vectors (CS-1208). Kani proves the reader never panics and never reads out of bounds on its bounded inputs.
- A planted panic is found by both.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
