---
id: CS-1908
title: "The styling program format and its validator: fixed-width instructions in three size classes, with limits and a provisional MAX_DISPATCH_WORK"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1853, CS-1325]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 2. It is CS-1793's item 2, and takes CS-1325's plan-format clause.

## Done when

- The style tree lowers to fixed-width instructions in three size classes, private to cesium-runtime (pre-release, CS-1648).
- A validator enforces limits on ops, registers, literals and bindings, and a provisional `MAX_DISPATCH_WORK`, set low and marked provisional until CS-1915 measures it.
- Constant-bounded loops (CS-1325) are unrolled.
- The design's checks 1 and 2 run on every program, and the format and validator are fuzzed under CS-1452.
