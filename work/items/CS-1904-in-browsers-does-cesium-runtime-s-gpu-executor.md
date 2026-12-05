---
id: CS-1904
title: In browsers, does cesium-runtime's GPU executor run on the engine's thread, outside the session's worker?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: small module on engine thread (Recommended): a second runtime module on the engine's thread with no parser, reading only twice-checked programs and fixed-layout buffers, falling back to the CPU path if it traps; the session and its parsers stay in their worker"
answered_at: 2026-12-05T16:30:18Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Section 11, decision 1. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates). Basis: security, a trust boundary.

## Question

In browsers, does cesium-runtime's GPU executor (the owner's "Runtime drives GPU", CS-1857: the runtime drives the GPU only through wgpu, with fixed kernels) run on the engine's thread, outside the tile session's worker? WebGPU devices can't move to a worker, so the executor must run where the device is. A dedicated worker isolates execution, not origin, so the worker isn't a security sandbox by itself (the note's section 4.1). What moves is runtime code onto the thread that holds the engine's state.

## Options and recommendation

- **A (recommended):** a second runtime module on the engine's thread that holds no parser and reads only twice-checked programs and fixed-layout buffers, falling back to the CPU path if it traps.
- **B:** the whole session on the engine's thread (CS-1649's 10.1 C). This undoes CS-1833's answer (10.1 A, the session in a worker).
- **C:** no GPU executor in browsers, the CPU path only. This is against the design's premise that at a billion points the GPU path is the real one.

## Answer

The owner chose A through the question tool on 2026-12-05. CS-1833's answer (the session in a worker) stands.
