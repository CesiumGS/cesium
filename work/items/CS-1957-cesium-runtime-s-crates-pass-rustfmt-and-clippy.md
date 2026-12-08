---
id: CS-1957
title: cesium-runtime's crates pass rustfmt and clippy on the 1.100.0 toolchain
kind: work
state: done
created: 2026-12-05
project: CS-1648
claimed_by: orch-11-CS-1957
---

> **Source:** CS-1927's report, relayed by orch-11 on 2026-12-05.

## Done when

- Every crate in `cesium-runtime/` is formatted with rustfmt and passes clippy on the pinned 1.100.0 toolchain, with any allowed lint named and explained.
- The runtime's check script runs both, so CI (CS-1813) catches drift.

## The owner's answer (2026-12-07)

"A: add the CI step (Recommended)", which is also the owner's merge decision for this `.github` change as described: one step in the runtime job, `node cesium-runtime/scripts/lint.mjs`, after the workspace's tests and the job's Node setup. It runs offline and installs nothing new: the pinned toolchain step installs rustfmt and clippy from `rust-toolchain.toml`.
