---
id: CS-2000
title: cesium-runtime's hostile-kernel tests run on wasm32, the way scripts/math-vectors.mjs runs the math crate
kind: work
state: proposed
created: 2026-12-05
project: CS-1648
needs: [CS-1928]
---

> **Proposed.** Source: CS-1928's re-review, relayed by orch-11 on 2026-12-05. Why now: the forward-pointer test shows the refusal natively, not the 32-bit overflow it guards against. The fix-round executor confirmed the trap and its fix in a scratch wasm32 debug build that isn't in the repository. Unblocks: hostile-input guards checked where they matter, on the 32-bit target 2.0 ships. Decider: owner. Filed 2026-12-05.

## Done when

- The runtime's hostile-kernel tests (the DAF, SPK and PCK readers' refusals among them) run on wasm32-unknown-unknown, the way `scripts/math-vectors.mjs` runs the math crate, and the forward-pointer test fails there when its guard is removed.
- It is checked once that `RUSTUP_AUTO_INSTALL=0` leaves a missing wasm32-unknown-unknown target alone, so the run skips cleanly rather than installing.
