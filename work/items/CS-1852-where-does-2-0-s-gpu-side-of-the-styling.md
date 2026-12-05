---
id: CS-1852
title: "Where does 2.0's GPU side of the styling pipeline live once it leaves cesium-runtime?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Fold into the design (Recommended): the pipeline design decides where and how 2.0's generic executor is built, with TypeScript in @cesium/core as the starting recommendation"
answered_at: 2026-12-05T07:58:59Z
answered_via: question-tool
answered_by: owner
---

## Question

Decision 3: under A, where does 2.0's WGSL generator live once it leaves the runtime: TypeScript in @cesium/core (recommended, reversing wgsl-input.md section 8), or a Rust crate 2.0 owns? Source: `docs/design/renderer-agnostic-output.md` (CS-1793, on main), section 10.

## Options

- (i) TypeScript in @cesium/core (recommended).
- (ii) A Rust crate owned by 2.0.

## Answer (the owner, 2026-12-05)

"Fold into the design (Recommended)". Under the owner's pipeline, the generator becomes 2.0's generic executor, so CS-1853 decides it, starting from TypeScript in @cesium/core.
