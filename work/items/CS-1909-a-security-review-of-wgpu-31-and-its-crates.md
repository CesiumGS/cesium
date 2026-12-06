---
id: CS-1909
title: A security review of wgpu 31 and its crates before cesium-runtime takes them (CS-1792)
kind: work
state: done
created: 2026-12-05
project: CS-1648
needs: [CS-1853]
claimed_by: orch-11-CS-1909
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 3, under CS-1792 (battle-tested crates, each security-reviewed before it's taken; readers of untrusted input sandboxed).

## Done when

- wgpu 31 and every crate it brings are reviewed and the review is written down: licenses, maintenance, RustSec advisories, the `unsafe` interop cesium-runtime would use, and the WebGPU and native backends.
- One exact wgpu version is pinned, and naga is aligned with it (the shader crate pins naga `=30.0.2` today).
- Nothing is added to cesium-runtime's dependencies here beyond what the review approves.

## Note (2026-12-05, the review)

The review is `cesium-runtime/reviews/wgpu-31.md`, recorded here as CS-1792 asks. It approves wgpu `=31.0.1`, approved on the owner's merge of this review (CS-1792), with two exact feature sets: `std`, `webgpu` and `wgsl` for the browser executor (50 crates, no naga), and `std`, `metal`, `dx12`, `vulkan` and `wgsl` for native hosts (64 to 75 crates per target). Default features and the OpenGL ES backend aren't approved. All 102 crates are permissive and compatible with the runtime's Apache-2.0. No RustSec advisory names a wgpu crate or naga, and the 28 advisories on 15 crates in wgpu's full tree are all patched at the versions here or withdrawn. The approval comes with nine conditions for CS-1910 and later items: one `unsafe` seam, explicit native options (no `dxcompiler.dll` by search order), per-backend handle contracts in the C header (Metal's wrappers state none), a pinned `wasm-bindgen` tool built from source, no vendoring inside a git checkout, notices shipped with the code, and following wgpu's latest major with a delta review each time.

naga moves to `=31.0.1` in the shader crate, the version wgpu 31.0.1 brings. No crate depends on wgpu yet: CS-1910 is the first to take it.

## Result

- The merge is the owner's under CS-1792: it adds bytemuck 1.25.2 and bytemuck_derive 1.12.1 to the workspace build. It isn't merge-on-green.
- Follow-up for the main session: third-party notices for cesium-runtime's linked crates (pxfm confirmed in the shipped module, plus Rust's standard library and compiler-builtins) before the first release that ships the module.
