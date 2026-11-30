---
id: CS-1342
title: The styling runtime builds, ships and loads as job types
kind: milestone
state: planned
created: 2026-11-24
project: CS-1648
outcome: The styling runtime's Rust workspace builds in CI, its WebAssembly package ships with the engine and loads as job types, and 2.0 pins cesium-runtime's package version.
constraints: [CS-1324 c?, CS-1208 c?, CS-1435 c?, CS-1643 c?]
---

## Notes

Joined 2.0.0-alpha.1 (CS-530) on 2026-11-24, when the owner planned CS-1324 and CS-1208 ("Plan all four"). The styling runtime's Rust workspace and its WebAssembly package come first, so later work (labels in CS-259, the WebGL 2 collision path in CS-1328) builds on them rather than on a stand-in. CS-1208 moves FORMAT.md and the conformance vectors to the IR crate, so 2.0 pins one source for them.

## Note (2026-11-29, the outcome)

At CS-1459's merge the outcome's last clause changed from pinning FORMAT.md and the conformance vectors to pinning cesium-runtime's package version (CS-1208 rescoped; CS-1458, CS-1539).

## Note (2026-11-29, the WGSL restructure)

CS-1435 (the workspace's crates, with the private tree's `cesium-style-tree`) joins from CS-421: alpha.1 needs it through CS-1170 (docs/design/wgsl-input.md §12.6). F3 (the tree, its evaluator and writers) joins once filed.

Re-homed from CS-190 to CS-1648 (cesium-runtime) on 2026-11-29, on the owner's word.
