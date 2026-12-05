---
id: CS-1813
title: The CI runtime job fetches cesium-runtime's crates and runs its math check
kind: work
state: planned
created: 2026-12-04
project: CS-10
needs: [CS-1643]
---

> **Source:** CS-1643's review (2026-12-05), relayed by orch-11. CS-1643 adds a root `runtime:math` script; CI's runtime job doesn't yet fetch the crates or run it, and its comment is stale.

## Done when

- The CI runtime job runs `cargo fetch` for cesium-runtime's workspace and then `runtime:math`, and its comment says what it checks.
- It changes `.github`, so its merge is the owner's.

## Note (2026-12-05, from CS-1781)

The runtime job also checks CS-1781's C interface: `cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml`, then `node cesium-runtime/scripts/header.mjs --check` and `node cesium-runtime/scripts/ctest.mjs`.
