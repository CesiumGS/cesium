---
id: CS-501
title: The styling language's form and semantics are decided
kind: milestone
state: planned
created: 2026-11-15
project: CS-190
outcome: "The owner has decided the styling language's form, where its spec lives, its semantics, and what editing the engine supports."
constraints: [CS-1140 c?, CS-1108 c?, CS-453 c?, CS-1345 c?, CS-1434 c?, CS-1439 c?, CS-1672 c?, CS-1671 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Proposed on 2026-11-15 for items no milestone held, and applied on the owner's answer. Its 3 items are constraints marked `c?` until shaping links each to a clause.

This was a learning milestone. A learning milestone is one whose check is a study: give it the study whose verdict answers its question as its check (`check: study <ID>`).

## Note (2026-11-23)

CS-265 and CS-266 closed as superseded by the owner's piecewise answers (CS-1108, CS-1129 to CS-1143). Their places here go to CS-1140 (the language: an experimental one of our own and a 1.x front end) and CS-1108 (per-feature state). CS-267 now needs CS-1140, CS-337 needs CS-1146, and CS-338 needs CS-1108.

## Note (2026-11-24)

CS-1345 joined: the design for data stages and sandboxed modules above the shading core (then Cesium IR), which settles the plan format's stage kinds and what the meter counts. The owner asked for it on 2026-11-24, and asked that no planned work sit outside the release chain.

## Note (2026-11-25, CS-1407)

CS-1407 (IR composition across viewers and a tiling pipeline) joined at the owner's word, beside CS-1345.

## Note (2026-11-25, the layout)

CS-1434 (the owner's layout: the IR crate, then cesium-runtime with each front end its own crate, then 2.0) and CS-1435 (the split itself) joined. CS-1401's Slang front end now needs CS-1435, so it is built as its own crate.

## Note (2026-11-25, CS-1439)

CS-1439 (CesiumJS 1.x as a viewer of cesium-runtime, styling first) joined at the owner's word.

## Note (2026-11-28)

The owner closed CS-55, CS-1407, CS-1413 and CS-1438 without merging, under CS-1458. CS-1459 (the restructure design) takes CS-1407's place.

## Note (2026-11-29, the board's health)

CS-1459 moves to CS-560 (alpha.1) and CS-1435 to CS-421 (alpha.2), where the work that needs each sits. Together they tied CS-421, CS-501 and CS-1342 into a loop on the board.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): CS-1462 settled the expressive language's form (Slang). CS-1345 and CS-1435 are rescoped, and the IR crate becomes `cesium-style-tree` (CS-1539 A).
