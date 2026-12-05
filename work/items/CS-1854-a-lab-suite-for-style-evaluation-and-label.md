---
id: CS-1854
title: A Lab suite for style evaluation and label collision on a large scene
kind: work
state: done
created: 2026-12-04
project: CS-1648
claimed_by: orch-11-CS-1854
---

> **Source:** CS-1793's note, section 11, item 1.

## Done when

- A Lab suite measures style evaluation and label collision on a large scene: per-tick feature-rate evaluation by the CPU path and a generated kernel, and collision by the CPU form, at 1,000,000 features and 20,000 candidates. (Amended 2026-12-05 per docs/design/styling-pipeline.md, section 12: the interpreter, the executor on a shared device and collision by a GPU kernel moved to CS-1915, which needs the interpreter and CS-1327.)
- Its runs are cited by run ID, and CS-1853's design uses them.

## Result (2026-12-05)

The Lab suite `largeScene` (bench/largeScene.ts, lab/pages.ts' `large-scene`) measures, on 977 tiles of 1,024 features (1,000,448) and 20,000 label candidates: a fused TypeScript stand-in for the CPU path (not the runtime's evaluator; how it compares with the runtime's CPU path can't be told until the runtime's column evaluator is exported), the generated kernel per tile and in chunks of at most 262,144 features (a comparison arm only: no shader is made from a style in the engine, docs/design/styling-pipeline.md section 6.6 and CS-1857), and collision by the CPU form. The interpreter and GPU collision slots report "not built yet" and point at CS-1915. Run: 2026-12-05T11-55-20-096Z-apple-metal-3 (Edge 158 headless, Apple M2, GPU timestamps on the GPU paths, every measured row agreeing with its check, no failures). CS-1853's design cites it through CS-1915, which reports section 8's measures.
