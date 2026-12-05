---
id: CS-1814
title: "Merge CS-1643: cesium-runtime's private style tree, column evaluator and WGSL writer, with the pxfm 0.1.30 math crate and an npm script"
kind: decision
state: done
created: 2026-12-04
project: CS-10
decider: owner
answer: "A: Merge it (Recommended): pinned to pxfm 0.1.30, guarded and recorded; re-pin when its fix ships; CS-1812 checks x86_64 before anything relies on it."
answered_at: 2026-12-05T03:37:42Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1643 into main? cesium-runtime gains its private expression tree, a column evaluator over feature tables and a WGSL writer, checked by readback tests (CPU and GPU agree on all 64 cases). It comes to you for two reasons. First, a new dependency: pxfm =0.1.30 (pure Rust, BSD-3-Clause OR Apache-2.0, no dependencies of its own) for correctly rounded math, which is in the crate graph of the shipped @cesium/runtime-wasm module and reaches its bytes once a front end evaluates on the CPU. Second, the root package.json gains one npm script, runtime:math (the WebAssembly half of the math check). The 1.x GLSL writer was removed after your answer that no shader code goes through the runtime to any renderer.

pxfm differs from CORE-MATH at 13 of 4,473 recorded vectors for hypot (by one unit in the last place) and one subnormal pow result; these are recorded, and its cheap-to-guard defects (pow(1, y), pow(x, 0), atan2 underflow sign, sinh(-0) on wasm32) are guarded. Native arm64 and wasm32 agree bit for bit on those 4,473 vectors: a sample, not a proof. Native x86_64 is unchecked: pxfm picks some paths at run time by the CPU's AVX and FMA support. The executor proposes a seeded cross-build check (arm64, wasm32, x86_64) before any native x86_64 build is relied on. pxfm's open pull request 99 would fix the hypot points; the alternative is to wait for that release. Reviews: Opus, then two scoped Sonnet re-reviews, no Important; the last checked the GLSL removal (WGSL output byte for byte unchanged). The Lab readback suite and a merge train run before the merge; it merges only if both pass.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it with pxfm 0.1.30: It merges, pinned, guarded and recorded; a cross-build check is filed before native x86_64 is relied on; on a fixed pxfm release, re-pin and regenerate the vectors.
- B. B. Wait for a fixed pxfm release: It stays unmerged until pxfm ships pull request 99's fixes; CS-1793 (renderer-agnostic output), which starts when CS-1643 merges, waits too.
- C. C. Hold it: It stays unmerged; the runtime has no style tree or WGSL writer.

Recommended: A. Merge it with pxfm 0.1.30. The differences are recorded and tested, the defects that matter are guarded, and it unblocks CS-1793 on the cesium-runtime path you put first.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

A, in the front matter.
