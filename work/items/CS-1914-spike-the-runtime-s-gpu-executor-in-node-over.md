---
id: CS-1914
title: "Spike: the runtime's GPU executor in Node over Dawn's navigator.gpu"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1909]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 8. It relates to CS-1876 and CS-1877 (Node on Dawn as 2.0's first native host).

## Done when

- A minimal WebAssembly module with wgpu on its WebGPU backend runs in Node with Dawn's package, with shims for `globalThis.Window` or `WorkerGlobalScope` and for `navigator.gpu`.
- The spike reports whether it requests a device (or takes one handed in, if CS-1916 exists), runs one fixed compute kernel, reads its result back, and turns Dawn's errors into wgpu's error kinds without a panic.
- It reports what works and what each shim costs, and runs under the `gpu` lock.
