---
id: CS-87
title: Content decode with priorities and cancellation, onto `Jobs`
kind: work
state: done
created: 2026-11-13
project: CS-12
needs: [CS-86]
claimed_by: orch-11-CS-87
touches: [packages/next/src/scene/engineContent.ts, packages/next/src/scene/engineScene.ts, packages/next/src/scene/Engine.ts, packages/next/src/tiles/**]
---

Content decode onto `Jobs`, with priorities and cancellation. Needs nothing beyond the first slice (CS-86).

## Done when

- Content decode runs at its tile's request priority.
- A decode is cancelled when its tile is deselected or evicted.
- Decoded content prepares its uploads in the apply phase.
- Moved, not met: a tileset's JSON (`fetchTilesetJson`) is parsed in a job, not on the main thread. Placed here on 2026-11-25 from CS-145's review: no Jobs item named it. It moved to CS-1437 on 2026-11-26 (see Notes).

## Notes

- 2026-11-26: the fourth done-when (a tileset's JSON parsed off the main thread) moved to CS-1437 at the owner's answer to CS-1436 ("Yes, in the runtime"). The runtime's 3D Tiles decoder parses and flattens the tileset in a job into a defined, versioned tile-table format. CS-87 closes as done without it.
- 2026-11-26: a loading tile keeps the priority it was requested at (the selection policies write `Tile.requestPriority` only while a tile is requested). The decode is an I/O job, posted at once, so the priority orders the apply phase. Refreshing it while a tile loads matters once the decode alone takes a CPU slot (CS-376).
- 2026-11-26: the third done-when, as met: the apply step puts the decoded content in the tileset's upload queue and does nothing else. The upload's own CPU work (the content summary, the height-normal walk) runs in the upload, under its budget. The apply phase now runs at the start of the tick, so content that arrives between ticks is uploaded in the next one.
