---
id: CS-1812
title: "A seeded cross-build math check: cesium-runtime's math gives bit-identical results on arm64, wasm32 and x86_64"
kind: work
state: planned
created: 2026-12-04
project: CS-10
needs: [CS-1643]
---

> **Source:** CS-1643's review (2026-12-05), relayed by orch-11. CS-1643 claims bit-for-bit agreement of cesium-runtime's math (pxfm, CS-1414) only on arm64 and wasm32; x86_64 isn't checked yet.

## Done when

- A seeded check runs the same inputs through cesium-runtime's math built for arm64, wasm32 and x86_64, and compares the results bit for bit.
- It runs in CI on each architecture CI has, and on this Mac for arm64 and wasm32; x86_64 runs on a runner or the Windows machine, with the run cited.
- Any difference is explained, and either fixed or stated in the claim CS-1643 makes.
