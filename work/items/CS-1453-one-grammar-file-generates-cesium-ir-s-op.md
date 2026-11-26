---
id: CS-1453
title: One grammar file generates Cesium IR's op tables, schema lists and Rust enum
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1435]
---

> **Planned through CS-1438.** Source: CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26.

## Done when

- One grammar file in the `cesium-ir` crate generates the op tables, the schema lists and the Rust enum, and the TypeScript side reads the same file. A test fails if a generated file is edited by hand.
