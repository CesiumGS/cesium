---
id: CS-1342
title: The styling runtime builds, ships and loads as job types
kind: milestone
state: planned
created: 2026-11-24
project: CS-1648
outcome: The styling runtime's Rust workspace builds in CI, its WebAssembly package ships with the engine and loads as job types, and 2.0 pins cesium-runtime's package version.
done_when:
  - "c1: The styling runtime's Rust workspace builds in CI, and its WebAssembly package ships with the engine and loads as job types."
  - "c2: The old public format's files are gone from @cesium/core, and 2.0 pins cesium-runtime's package version."
  - "c3: The workspace has the private tree's crate, each front end in its own crate over it, and the shader module's crate."
  - "c4: cesium-runtime has its private expression tree, a column evaluator over feature tables, and WGSL and 1.x GLSL writers, each with readback tests."
constraints: [CS-1324 c1, CS-1208 c2, CS-1435 c3, CS-1643 c4, CS-1812 c4, CS-1813 c1, CS-1451 c4, CS-1957 c?, CS-1958 c?]
check: "integration-test CI building cesium-runtime's workspace, with the engine loading its package as job types and the readback tests passing"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

Joined 2.0.0-alpha.1 (CS-530) on 2026-11-24, when the owner planned CS-1324 and CS-1208 ("Plan all four"). The styling runtime's Rust workspace and its WebAssembly package come first, so later work (labels in CS-259, the WebGL 2 collision path in CS-1328) builds on them rather than on a stand-in. CS-1208 moves FORMAT.md and the conformance vectors to the IR crate, so 2.0 pins one source for them.

## Note (2026-11-29, the outcome)

At CS-1459's merge the outcome's last clause changed from pinning FORMAT.md and the conformance vectors to pinning cesium-runtime's package version (CS-1208 rescoped; CS-1458, CS-1539).

## Note (2026-11-29, the WGSL restructure)

CS-1435 (the workspace's crates, with the private tree's `cesium-style-tree`) joins from CS-421: alpha.1 needs it through CS-1170 (docs/design/wgsl-input.md §12.6). F3 (the tree, its evaluator and writers) joins once filed.

Re-homed from CS-190 to CS-1648 (cesium-runtime) on 2026-11-29, on the owner's word.
