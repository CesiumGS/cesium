---
id: CS-97
title: The transferable tile table
kind: work
state: dropped
reason: "Merged into CS-1437 on the owner's answer to CS-1840 (CS-1649 10.7, \"A: retire it\"): the tile table is cesium-runtime's."
created: 2026-11-13
project: CS-12
needs: [CS-96]
---

The transferable tile table of `docs/design/tile-selection-and-memory.md` ("Structure and formats"), the second condition for moving tile selection off the main thread (CS-98), after a fresh profile (CS-96).

## Note (2026-12-05, CS-1649's design)

Merges into CS-1437 on the owner's answer to CS-1840 (CS-1649's decision 10.7, "A: retire it"): the tile table is cesium-runtime's, and CS-1437 builds it.
