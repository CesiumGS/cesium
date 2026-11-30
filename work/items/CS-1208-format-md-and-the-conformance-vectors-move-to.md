---
id: CS-1208
title: The old public format's files leave @cesium/core, and 2.0 pins cesium-runtime's package
kind: work
state: done
created: 2026-11-23
project: CS-10
needs: [CS-1324, CS-1459]
claimed_by: orch-11-CS-1208
touches: [packages/core/src/ir/FORMAT.md, packages/core/test/**, test/**]
---

> **Proposal.** Source: `docs/design/styling-runtime.md` (CS-1146, merged a2f2493930), section 13's list, relayed by orch-11 (2026-11-24). Why: CS-1130 puts Cesium IR's spec and conformance vectors in the Rust workspace's IR crate, and 2.0 pins a version and runs the vectors. Waits for the workspace, which isn't started and has no item yet. Size: small once the crate exists. Decider: owner. Filed 2026-11-24.

## Done when

> **Rescoped on 2026-11-29** at CS-1459's merge: CS-1458 A and CS-1539 A remove the public IR format, so this item retires it rather than pinning it. The earlier lines are kept under "Earlier done-when".

- `FORMAT.md`, its schema, `extensions.json` and `ir/json.ts`, with their tests, leave `@cesium/core`.
- cesium-runtime's README says its expression tree is private.
- 2.0 pins cesium-runtime's package version; a version change is a deliberate commit.
- The conformance vectors become readback tests through the runtime's public job types.

### Earlier done-when

- `FORMAT.md` and the conformance vectors live in the IR crate, and this repository keeps a pointer, not a copy.
- 2.0 pins one version of the vectors and runs them in its tests; a version change is a deliberate commit.

2026-11-24, from CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 4, on CS-258's branch until it merges): this item needs the runtime's workspace (CS-1324), where the IR crate lives.

## Notes

Planned by the owner on 2026-11-24 ("Plan all four"). It is in 2.0.0-alpha.1 through CS-1342, after CS-1324.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): retitled to its rescoped done-when. It stays in alpha.1.
