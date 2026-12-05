---
id: CS-1513
title: "The model sink as a capability: an opaque decoded-asset handle, annotated"
kind: work
state: planned
created: 2026-11-28
project: CS-191
needs: [CS-556, CS-1189]
---

> **Planned** from CS-1049's design (`docs/design/lifetime-and-boundary.md`, Appendix D, row 6), merged on 2026-11-29 on the owner's CS-1481 A. The appendix lists what this row builds and its tests.

## Done when

- The decoded asset crosses the model sink as an opaque handle, with its annotation in CS-1512's format.
- Tests: its walk and sink cases.

## Note (2026-12-05, from CS-1512)

CS-1512's review (M2): this item should name the exact PENDING entries in the trust-boundary byte budgets (CS-1512's annotations on the schema) that it must clear, so finishing it removes them by name.
