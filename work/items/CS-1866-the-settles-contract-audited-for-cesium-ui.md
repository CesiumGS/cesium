---
id: CS-1866
title: The settles contract audited for @cesium/ui, @cesium/measure and @cesium/ion's async calls
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1469]
---

> **Source:** CS-1469's review (2026-12-05), relayed by orch-11. CS-1469 made every async call in @cesium/core settle; the other packages weren't audited.

## Done when

- Every public asynchronous call in @cesium/ui, @cesium/measure and @cesium/ion settles: it resolves, or rejects with a typed error, and on teardown it rejects with an AbortError (CS-1865).
- Fault-injection tests cover each, as CS-1469's do for core.
