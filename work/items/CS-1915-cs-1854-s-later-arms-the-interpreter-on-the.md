---
id: CS-1915
title: "CS-1854's later arms: the interpreter on the executor, the executor on a shared device, and GPU collision, toward a billion points"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1910, CS-1911, CS-1327, CS-1854]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 9. It takes the arms CS-1854 reports as not built.

## Done when

- The interpreter on the executor, the executor on a shared device, and collision by the GPU kernel are measured in Lab, first at CS-1854's scene and then on a synthetic point cloud generated in Lab toward a billion points.
- It reports the design's section 8 measures, through Dyno, with run IDs.
- It sets the measured `MAX_DISPATCH_WORK` in place of CS-1908's provisional one.
- Its result is what CS-1906's trigger reads: whether a gap remains that tuning the interpreter can't close.
