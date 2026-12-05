---
id: CS-449
title: "Main-thread selection made cheaper before it moves: display and updateVisibility cut"
kind: work
state: dropped
reason: "Dropped on the owner's answer to CS-1840 (CS-1649 10.7, \"A: retire it\"): it cuts main-thread selection code that gives way when selection moves into cesium-runtime's session."
created: 2026-11-14
project: CS-12
needs: [CS-96]
---

## Done when

Tile selection on the main thread is cheaper before it moves: `display` and `updateVisibility` are cut, guided by CS-96's fresh profile. Then traversal moves to a worker over the tile table (CS-98).

Detail: `docs/design/job-system.md`, next steps, item 2.

## Note (2026-12-05, CS-1649's design)

Dropped on the owner's answer to CS-1840 (CS-1649's decision 10.7, "A: retire it"): it cuts code that gives way once selection runs in cesium-runtime's session (CS-1662).
