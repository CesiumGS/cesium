---
id: CS-1976
title: 2.0's KHR_interactivity function reader into the route compiler's IR, with the reader's limits
kind: work
state: planned
created: 2026-12-05
project: CS-17
needs: [CS-59, CS-1969, CS-1971]
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 14.1, item 3. Under CS-1969 A (glTF plus a `BENTLEY_curvilinear_function` extension) and CS-1971 A (content, under limits).

## Done when

- 2.0 reads a KHR_interactivity function into the route compiler's IR, beside `parse.ts` and behind `lazyIr.ts`, with the reader's limits of section 4.3.
- It agrees with cesium-runtime's reader on the shared curvilinear record.
- The handbook's Transform graph tab says how a function can be given as a graph.
