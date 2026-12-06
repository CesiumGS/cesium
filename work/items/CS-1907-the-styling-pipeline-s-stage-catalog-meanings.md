---
id: CS-1907
title: "The styling pipeline's stage catalog: meanings, data layouts, CPU forms, reference vectors, record formats and the ramp table"
kind: work
state: done
created: 2026-12-05
project: CS-1648
needs: [CS-1853]
claimed_by: orch-11-CS-1907
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 1. It narrows CS-1793's item 6 to the ramp (the note's section 10.4).

## Done when

- The stage catalog is written down and implemented as cesium-runtime's reference: each stage's meaning, data layout, CPU form and reference vectors, for `evaluate`, `generate`, `aggregate` and `emit` (`collide` is CS-1328's).
- The attribute formats, and the billboard and decal records with their version kinds, are specified and tested.
- The per-tick terrain input's form, and the ramp table, are specified.
- The reference vectors run in the runtime's tests and are what the GPU interpreter (CS-1911) and 2.0's binding (CS-1912) check against.
