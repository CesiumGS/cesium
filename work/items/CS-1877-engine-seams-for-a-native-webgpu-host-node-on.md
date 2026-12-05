---
id: CS-1877
title: "Engine seams for a native WebGPU host, Node on Dawn first: a GPU handed in, a host-driven target and tick loop, image decoding without a 2D canvas, and a worker_threads adapter"
kind: work
state: planned
created: 2026-12-05
project: CS-1456
needs: [CS-1876]
---

> **Source:** CS-1782's round 2 (2026-12-05), relayed by orch-11.

## Done when

- The engine takes a GPU handed in by the host (no `navigator.gpu` lookup), a host-driven render target and tick loop, image decoding without a 2D canvas, and a `worker_threads` adapter for Node.
- Engine tests and the Lab's parity suites can run on Node with Dawn's `webgpu` package, on a real GPU, under the gpu lock, and their images match the browser's (CS-1782's parity scene first).
- The seams serve the other hosts too (Electron, Deno later); nothing is Node-only in core.
- Adding Dawn's package to a repository manifest is the owner's merge, with its security review (CS-1792).
