---
id: CS-1813
title: The CI runtime job fetches cesium-runtime's crates and runs its math check
kind: work
state: done
created: 2026-12-04
project: CS-10
needs: [CS-1643]
claimed_by: orch-11-CS-1813
---

> **Source:** CS-1643's review (2026-12-05), relayed by orch-11. CS-1643 adds a root `runtime:math` script; CI's runtime job doesn't yet fetch the crates or run it, and its comment is stale.

## Done when

- The CI runtime job runs `cargo fetch` for cesium-runtime's workspace and then `runtime:math`, and its comment says what it checks.
- It changes `.github`, so its merge is the owner's.

## Note (2026-12-05, from CS-1781)

The runtime job also checks CS-1781's C interface: `cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml`, then `node cesium-runtime/scripts/header.mjs --check` and `node cesium-runtime/scripts/ctest.mjs`.

## Note (2026-12-05, fix round)

- The first green runtime CI run on a pushed branch confirms what no local run could: the AVX and FMA paths, the C test under gcc, and the wasm byte match.
- Follow-up for the main session to file: kind work, needs CS-1813, "Confirm the runtime job's first CI run on ubuntu-24.04: AVX/FMA paths, the C test under gcc, wasm byte match".
- f1457d9049's wasm rebuild is byte-identical to main's 2e2774c189, so it drops out on replay.
