---
id: CS-1957
title: cesium-runtime's crates pass rustfmt and clippy on the 1.100.0 toolchain
kind: work
state: planned
created: 2026-12-05
project: CS-1648
---

> **Source:** CS-1927's report, relayed by orch-11 on 2026-12-05.

## Done when

- Every crate in `cesium-runtime/` is formatted with rustfmt and passes clippy on the pinned 1.100.0 toolchain, with any allowed lint named and explained.
- The runtime's check script runs both, so CI (CS-1813) catches drift.
