---
id: CS-1910
title: "cesium-runtime's GPU executor: one submission per tick on a shared device, in WebAssembly for the engine's thread and through C and Rust natively"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1908, CS-1909, CS-1904, CS-1905, CS-1781, CS-1916]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 4. It takes CS-1793's item 3: viewer capabilities and hooks become device attachment and refusals by name. If CS-1905 is answered A, this also needs CS-1916.

## Done when

- cesium-runtime's GPU executor exists as a WebAssembly module for the engine's thread (as CS-1904 decides) and through the C and Rust interface natively (CS-1781).
- It attaches the GPU device as CS-1905 decides; allocates outputs, scratch and read-column sets inside a grant; takes per-tick inputs; and makes one submission per tick.
- It handles a lost device natively and in browsers, installs no panicking error handler, reports a trap and recovers with a new instance, and reads counters back through a ring of buffers.
- It runs only fixed kernels that ship with the runtime (CS-1857); no kernel is made from a style.
