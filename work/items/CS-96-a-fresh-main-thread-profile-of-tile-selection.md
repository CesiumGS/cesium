---
id: CS-96
title: A fresh main-thread profile of tile selection
kind: work
state: planned
created: 2026-11-13
project: CS-12
needs: [CS-1841]
---

A fresh profile of tile selection on the main thread, the first condition for moving it off (CS-98).

## Note (2026-12-05, CS-1649's design)

Stays, as the baseline profile of tile selection, on the owner's answer to CS-1840 (CS-1649's decision 10.7, "A: retire it"). It uses CS-1841's phase metrics (selection time per tick and the rest), so it needs CS-1841. CS-98, CS-97, CS-449 and milestone CS-464 are retired.

## Note (2026-12-05, after CS-464)

CS-464 was dropped under CS-1840 (10.7 A). This item now sits in CS-1651, where the tile pipeline moves into cesium-runtime.
