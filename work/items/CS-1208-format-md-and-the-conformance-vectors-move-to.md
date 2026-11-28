---
id: CS-1208
title: FORMAT.md and the conformance vectors move to the IR crate, and 2.0 pins them
kind: work
state: planned
created: 2026-11-23
project: CS-10
needs: [CS-1324, CS-1459]
touches: [packages/core/src/ir/FORMAT.md, packages/core/test/**, test/**]
---

> **Proposal.** Source: `docs/design/styling-runtime.md` (CS-1146, merged a2f2493930), section 13's list, relayed by orch-11 (2026-11-24). Why: CS-1130 puts Cesium IR's spec and conformance vectors in the Rust workspace's IR crate, and 2.0 pins a version and runs the vectors. Waits for the workspace, which isn't started and has no item yet. Size: small once the crate exists. Decider: owner. Filed 2026-11-24.

## Done when

- `FORMAT.md` and the conformance vectors live in the IR crate, and this repository keeps a pointer, not a copy.
- 2.0 pins one version of the vectors and runs them in its tests; a version change is a deliberate commit.

2026-11-24, from CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 4, on CS-258's branch until it merges): this item needs the runtime's workspace (CS-1324), where the IR crate lives.

## Notes

Planned by the owner on 2026-11-24 ("Plan all four"). It is in 2.0.0-alpha.1 through CS-1342, after CS-1324.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
