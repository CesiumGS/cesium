---
id: CS-560
title: Content from any source loads through one module seam
kind: milestone
state: planned
created: 2026-11-16
project: CS-191
outcome: An application loads 3D Tiles, the globe's terrain and imagery, glTF files, MVT, Esri services and USD through one content-source interface, importing only the source modules it uses.
constraints: [CS-552 c?, CS-554 c?, CS-555 c?, CS-556 c?, CS-1170 c?, CS-559 c?, CS-553 c?, CS-808 c?, CS-809 c?, CS-810 c?, CS-831 c?, CS-847 c?, CS-848 c?, CS-849 c?, CS-903 c?, CS-904 c?, CS-906 c?, CS-898 c?, CS-902 c?, CS-914 c?, CS-1049 c?, CS-1399 c?, CS-1459 c?, CS-1512 c?, CS-1513 c?, CS-1558 c?, CS-1560 c?, CS-1591 c?, CS-1586 c?, CS-1590 c?]
---

## Notes

Committed by the owner's release plan on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`).

CS-808 (the data-resource provider), CS-809 (the fetch and credential provider), CS-810 (the imagery and terrain provider seam) and CS-811 (2.0's own decoders) joined on 2026-11-21, on the owner's word in a review of 2.0's seams.

CS-831 (a design for editing back through the seams) joined on 2026-11-21, so the seam's write path is designed before it freezes.

CS-847 (the seam's core), CS-848 (render features, public from alpha.1) and CS-849 (streams for push sources) joined on 2026-11-21, from CS-552's plan.

On 2026-11-24, CS-1334 joined: it was planned in no milestone, and alpha.1 already needs it through CS-557 and CS-558.

On 2026-11-24, CS-902 and CS-914 joined. They were planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25, CS-1049)

CS-1049 (one lifetime and boundary design) joined at the owner's word. CS-848, here, waits on it before its next round.

## Note (2026-11-25)

CS-1399 (a removed view's bit is cleared before its ID is reused) joined: a live bug on main, found by CS-572's review.

## Note (2026-11-29, the board's health)

CS-1459 (the WGSL restructure design) joins: CS-1170, here, needs it, so alpha.1 needs it. It was named by CS-421 and CS-501, which alpha.1 doesn't need; that crossing tied CS-421, CS-501 and CS-1342 into a loop on the board.

CS-557, CS-558, CS-1334 moved to CS-1639 on 2026-11-29: they need CS-1639's vector drawing, and CS-1639 needs this milestone's seam, so the two milestones waited on each other. Both are in alpha.1.

CS-1512, CS-1513, CS-1557, CS-1558, CS-1559, CS-1560, CS-1564, CS-1565, CS-1566, CS-1591, CS-1586, CS-1590 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

CS-1626 joined from CS-668 on 2026-11-29. CS-1557 (the parent handle) moved to CS-420, since it needs the public API review (CS-102).

CS-1559 (groups at write time) moved to CS-420 on 2026-11-29 with CS-1557, which it needs.

CS-1626 then moved on to CS-458 the same day, where the fetch budgets live, to break a loop between CS-458, CS-459, CS-497 and this milestone.

CS-1564 and CS-1565 moved to CS-497 the same day: they need CS-269 and CS-1626, whose milestones need this one, so keeping them here made a loop.

CS-1566 (a file-system reader for Node and Electron) followed CS-1565 to CS-497, since it needs it.

CS-811 (2.0 owns its texture and mesh decoders) moved to CS-1651 on 2026-11-30: its decoders follow CS-1649's design for decoding in cesium-runtime.
