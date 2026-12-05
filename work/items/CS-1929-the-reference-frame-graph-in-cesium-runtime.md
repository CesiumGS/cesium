---
id: CS-1929
title: "The reference-frame graph in cesium-runtime: catalog, host reference frames, per-instant caches, revisions, routes, motion and accuracy, with the batched tick query, checked against @cesium/frames"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1927, CS-1928, CS-1828, CS-1924]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- cesium-runtime holds the reference-frame graph: the catalog, host reference frames, per-instant caches, revisions, routes, motion and accuracy.
- A batched tick query and point batches answer on the caller's thread.
- A vector record and the frames data tests check it against `@cesium/frames`.

## Notes

Item 3. CS-1924 was answered A on 2026-12-05, so it covers the whole graph.

The owner, 2026-12-05, asked where the graph's build items go: "All four in alpha.1 (Recommended)". Committed to milestone CS-1786, clause c4.
