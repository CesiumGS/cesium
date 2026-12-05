---
id: CS-1853
title: "Design: the styling pipeline's interface: frontends to one IR, runtime stages fed by viewer inputs each tick, per-tick shapes out, and one generic GPU executor per viewer"
kind: work
state: done
created: 2026-12-04
project: CS-1648
claimed_by: orch-11-CS-1853
---

> **Source:** the owner's answers on CS-1793's decisions (CS-1850, CS-1851, CS-1852), 2026-12-05. CS-1793's note, `docs/design/renderer-agnostic-output.md`, is the starting point: its options A and D, its hooks (section 5), costs (section 7) and security boundaries (section 8).

## Done when

- **A design note** in `docs/design/` describes the styling pipeline end to end, as the owner put it in CS-1850:
  - **frontends** in cesium-runtime for the styling languages (3D Tiles styling 1.1, Mapbox and MapLibre expressions, .lyrx, our extended language), compiling to one IR;
  - **stages** fed by viewer inputs each tick (camera distances, terrain gradients, scene time and others), including collision, aggregation and generators, each defined once with its meaning, data layouts and reference vectors, and each run on the CPU by the runtime;
  - **outputs:** per-tick shapes for the engine to draw, as decals on terrain or billboards with configurable orientations, for every content type;
  - **the interface representation** a viewer receives, versioned, and how a host's **one generic GPU executor** runs every stage fast to drive draws and animation, with the runtime's CPU path as the fallback;
  - where 2.0's executor lives (CS-1852), starting from TypeScript in @cesium/core;
  - a fixed interpreter (CS-1793's D) as one way to build the executor, measured against generated kernels in CS-1854.
- **Security:** styles attached to content are untrusted and declarative only; custom shaders come only from trusted sources the host decides; every executor validates what it runs.
- **Consistency:** every executor reproduces the runtime's reference vectors within a stated tolerance, for every stage.
- **Build items** follow from the note (CS-1793's section 11 items 2 to 6 are inputs, rescoped to it), with CS-1325, CS-1327 and CS-1328 rescoped to it.
- Decisions for the owner come back as decision items, and the note settles none of them.

## Not decided here

- The prototype the owner described stays out of the repository; this note works from the owner's description above.

## Note (2026-12-05, the GPU executor)

The owner asked: "would running this runtime pipeline on the gpu make it hard to maintain this abstraction layer? if we're talking about styling a billion points, say, a cpu driven pipeline executor is going to choke. how might we design a gpu executor that could be shared across viewers? or does that put us back in the world of viewers writing their own kernels to implement parts of the pipeline?"

Offered two ways to share a GPU executor without viewers writing kernels, the owner chose "Runtime drives GPU (Recommended)". So the design leads with this:

- **The runtime owns the GPU side** as fixed, trusted code: a GPU interpreter that runs the compiled style program as data, and fixed kernels for stages such as collision and aggregation. No shader is ever made from a style.
- **The runtime drives the GPU itself on the host's device,** through wgpu over a device the host hands it (WebGPU in browsers, Vulkan, Metal or D3D12 natively). The viewer shares its device and draws from the output buffers, with no copies.
- **For a host that won't share its device,** the runtime ships the same kernels as portable shader source (WGSL, translated by naga per backend), and the viewer writes a thin adapter that binds buffers, dispatches in the runtime's order and draws the outputs.
- **The CPU path** stays the reference and the fallback, for WebGL 2 (no compute) and small loads. At a billion points, the GPU path is the real one.
- **The design states** whether a fixed, trusted kernel library shipped with the runtime fits the owner's rule that no custom shaders go through the runtime (CS-1778): content still never supplies code. That comes back to the owner as a decision.
- Measured in Dyno at a billion points (CS-1854's scene, scaled up), against the CPU path.

## Note (2026-12-05, kernels only through wgpu)

CS-1857 (the owner, "Only via wgpu"): the runtime's fixed kernels run only when the runtime runs them itself, through wgpu, on a device the host shares. It never hands shader source to a host, so the portable-source adapter for hosts that won't share a device is dropped; such a host uses the CPU path.

## Note (2026-12-05, the design)

The design is `docs/design/styling-pipeline.md`. Front ends write the private tree, the one IR. The session compiles each style to programs, checks them, and runs every stage's CPU form as the reference and the fallback. The runtime's GPU executor runs fixed WGSL kernels through wgpu on the shared device: an interpreter in three size classes, plus `generate`, `aggregate`, `collide` and `emit`. Out come attribute columns, and billboards and decals with versioned layouts, for every content type.

WebGPU devices can't move to a worker, so in browsers the executor is a second runtime module on the engine's thread, with no parser in it. The executor owns its outputs and scratch inside the host's byte grant, submits once per tick before the viewer's cull, and recovers from a lost device.

## Note (2026-12-05, review fixes)

The review found that the first version moved the ownership of 2.0's GPU device as a call. wgpu 31.0.1 can't wrap a host's `GPUDevice` or `GPUBuffer`, its `Adapter` has no `as_webgpu`, and its adapter facts on the WebGPU backend carry no vendor or architecture. So a device the executor makes costs 2.0 its adapter facts, its own recovery and a wgpu load on every page. Who creates the device is now an owner decision (decision 2). The note recommends that the host keeps creating it and hands it in, through a small wgpu addition carried as a patched pin until upstream takes it.

The note now also states three things as they are. 2.0 draws from shared slabs, so the columns a stage reads are a second GPU copy unless wgpu can wrap host buffers. The WebAssembly build aborts on a panic, so the browser's executor installs no panicking error handler, and a trap moves every GPU-styled output to the CPU path until a new instance recovers. CS-1876 chose Node on Dawn for tests, so tests in Node cover the GPU executor only if a spike shows it running over Dawn's `navigator.gpu`. The program format stays private, as a call. CS-1854's interpreter, executor and GPU collision arms will be reported not built, and move to a new item.

Costs are "can't tell" until the measurements run. Three decisions go to the owner: the executor on the engine's thread; who creates the browser's device; and, only if a measurement shows a gap, generated kernels run by the runtime itself, which would reopen "No shader is ever made from a style". Ten build items follow, with rescopes of CS-1325, CS-1327, CS-1328, CS-1854 and CS-1793's items 2 to 6 (item 4 dropped).
