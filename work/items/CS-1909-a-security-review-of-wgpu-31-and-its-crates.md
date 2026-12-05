---
id: CS-1909
title: A security review of wgpu 31 and its crates before cesium-runtime takes them (CS-1792)
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1853]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 3, under CS-1792 (battle-tested crates, each security-reviewed before it's taken; readers of untrusted input sandboxed).

## Done when

- wgpu 31 and every crate it brings are reviewed and the review is written down: licenses, maintenance, RustSec advisories, the `unsafe` interop cesium-runtime would use, and the WebGPU and native backends.
- One exact wgpu version is pinned, and naga is aligned with it (the shader crate pins naga `=30.0.2` today).
- Nothing is added to cesium-runtime's dependencies here beyond what the review approves.
