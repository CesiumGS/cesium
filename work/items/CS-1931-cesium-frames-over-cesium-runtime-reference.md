---
id: CS-1931
title: "@cesium/frames over cesium-runtime: reference frames as handles, one batched placement a tick, a framesCrossing arm over the real graph, and today's TypeScript edges removed once nothing regresses"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1930, CS-1924]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- `@cesium/frames` holds reference frames as handles over cesium-runtime's graph, and the camera layer makes one batched placement a tick.
- Dyno's `framesCrossing` gains an arm that calls the real graph's batched `place()`, with its status and revision columns.
- Today's TypeScript edges are removed once the records, the frames data tests, Dyno's frames scenes and `framesCrossing` show no regression.
- The handbook's Frames entry (`handbook/src/modules.tsx`) and the Georeference tab's "Frames and placement" section (`handbook/src/tabs/georeference.tsx`) say where the graph runs.

## Notes

Item 5. CS-1924 was answered A on 2026-12-05, so it goes ahead in full.

The owner, 2026-12-05, asked where the graph's build items go: "All four in alpha.1 (Recommended)". Committed to milestone CS-1786, clause c4.
