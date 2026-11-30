---
id: CS-1452
title: Fuzz cesium-runtime's style parsers and the shader module's checks with cargo-fuzz, and model-check the interpreter with Kani, in CI
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1449, CS-1459]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. The owner allowed Kani and cargo-fuzz in CI only, with nightly Rust for the fuzz job ("All three in CI").

## Done when

- cargo-fuzz fuzzes the runtime's style parsers (1.x JSON, MapLibre) and the shader module's checks in CI, seeded from their fixtures. It asserts that every writer output passes the validation's checks 4 and 5 (`docs/design/wgsl-input.md`, section 4.1).
- Once CS-1463 builds an interpreter, Kani proves it never panics and never reads out of bounds on its bounded inputs.
- A planted panic is found.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): there is no checking reader; the parsers and checks are fuzzed instead. The need on CS-1208 is dropped.
