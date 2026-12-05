---
id: CS-320
title: "Paging: a thrash-rate metric, working-set eviction, a prefetch band sized by hit rate"
kind: work
state: planned
created: 2026-11-13
project: CS-194
needs: [CS-1662, CS-1841]
---

## Done when

The paging lessons applied and measured.

Detail: `docs/history/budgeted-selection-milestone.md`; `docs/design/tile-selection-and-memory.md`.

## Note (2026-12-05, CS-1649's design)

Built in cesium-runtime's session (CS-1843): the session's own record and eviction choice (the design's sections 4.3 and 4.4). The thrash rate is a session stat that CS-1841's metrics record.

Needs CS-1662 (`Budgeted` as built in the session) and CS-1841 (Dyno records the tile pipeline). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
