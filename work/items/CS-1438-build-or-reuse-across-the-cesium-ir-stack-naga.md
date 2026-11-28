---
id: CS-1438
title: "Build or reuse across the Cesium IR stack: naga as the only shader backend, egglog, Z3, KHR_interactivity, MLIR for native"
kind: work
state: dropped
reason: "Closed on the owner's word (2026-11-28): CS-1454, CS-1458 and CS-1460 settled its build-or-reuse questions. CS-1459 reads its checked naga figures from branch hitld/CS-1438-ir-reuse."
created: 2026-11-25
project: CS-10
---

> **Committed by the owner (2026-11-25).** Asked what MLIR is and whether we can use it, the owner said: "would love to use an existing tool here rather than invent our own if we can". The chief of staff found that no existing tool gives Cesium IR's core (pure, total, rate-typed, running in the browser and a lean Rust runtime), but that most of the stack around it can be reused. The owner then said "yes" to this audit.

## Done when

A design note, `docs/design/ir-reuse.md` or a section of `core-ir.md`, decides build or reuse for each piece of the Cesium IR stack, with evidence: size in the browser and in WebAssembly, licenses, stability, maintenance and a small measured trial where it matters. It covers at least:

- **Shader emitters:** naga as the only backend. Cesium IR lowers into naga's IR, and naga writes WGSL, GLSL ES 3.00, and later Metal, HLSL and SPIR-V. Our own WGSL and GLSL emitters (CS-51, CS-52) would retire. The note covers naga's IR instability (`core-ir.md`: every major release changed it), pinned through our crate (CS-57), and whether the WebGL 2 GLSL matches today's.
- **Front ends:** the Slang compiler and naga's WGSL parser, through SPIR-V (CS-1401).
- **Rewriting and optimization:** egglog or egg (equality saturation, Rust, WebAssembly) against hand-written passes.
- **Interchange:** KHR_interactivity's graph JSON (CS-59), read and written.
- **Verification:** Z3 for proving rewrite rules, which has a WebAssembly build, and Kani or cargo-fuzz for the Rust reader.
- **Math:** a correctly rounded library, following the bit-for-bit spike (CS-1413).
- **A native path:** MLIR, with a Cesium IR dialect generated from our grammar, lowering to LLVM or PTX for a native backend, such as the path tracer on OptiX. Native only, never in the browser.
- **The format's tooling:** whether the reader, writer and conformance tests are generated from one grammar file, as SPIR-V's are, and what existing schema tool does it.

What stays ours is named and kept small: the format, the checking reader, the semantics and conformance vectors, and the reference evaluator.

Each adopted tool gets its follow-up item, listed for the main session to file. Each new dependency is listed as the owner's call, as AGENTS.md requires.
