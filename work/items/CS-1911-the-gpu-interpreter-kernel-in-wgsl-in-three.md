---
id: CS-1911
title: The GPU interpreter kernel in WGSL, in three size classes, conformant with the CPU evaluator
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1908, CS-1910]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 5. It takes CS-1793's item 5, no longer a spike: this is the executor's kernel.

## Done when

- The GPU interpreter kernel is written in WGSL in three size classes, with every loop bounded by a constant, every buffer index clamped, and naga validation (AGENTS.md's GPU safety rules).
- Its Metal output is read with `scripts/dumpMsl.mjs` before the first browser run.
- It matches CS-1908's CPU evaluator within stated tolerances on CS-1907's reference vectors, run under CS-1908's provisional `MAX_DISPATCH_WORK`.
