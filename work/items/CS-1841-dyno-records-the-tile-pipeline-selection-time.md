---
id: CS-1841
title: "Dyno records the tile pipeline: selection time per tick, decode time per tile on the worker, the apply phase's time and bytes copied across the boundary as suite metrics; a tileset.policy axis with its options; and the runtime module's size and start in each run"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-568]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 1, and sections 7.4, 8.1 and 8.3, with the owner's answers on 2026-12-05.

## Done when

- Dyno's suite records the tile pipeline's phases as metrics: selection time per tick, decode time per tile on the worker, the apply phase's time, and the bytes copied across the boundary. Today it records none of them separately.
- A run can set a `tileset.policy` parameter, with the policy's options, so one run compares `budgeted`, `stepwise` and any other policy on the same scenes and cameras.
- Each run records the runtime module's size (raw and gzip) and its start time, as the Lab's `stylingRuntime` instrument does today.
- CS-568 has made L1′ (`dyno lab lod`) run again, which the policy axis needs. CS-96 uses these metrics for its baseline profile.
