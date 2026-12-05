---
id: CS-464
title: Tile selection runs off the main thread
kind: milestone
state: dropped
reason: "overtaken by the session (CS-1649 10.7 A)"
created: 2026-11-15
project: CS-12
outcome: "A fresh profile guides cuts to main-thread selection, then traversal runs in a worker over a transferable tile table."
constraints: [CS-96 c?, CS-449 c?, CS-97 c?, CS-98 c?, CS-1007 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Proposed on 2026-11-15 for items no milestone held, and applied on the owner's answer. Its 4 items are constraints marked `c?` until shaping links each to a clause.

## Note (2026-12-05, CS-1649's design)

Overtaken by cesium-runtime's session (CS-1843), on the owner's answer to CS-1840 (CS-1649's decision 10.7, "A: retire it"). CS-98 and CS-449 are dropped and CS-97 merges into CS-1437. CS-96 stays as the baseline profile.
