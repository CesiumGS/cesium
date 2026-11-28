---
id: CS-1413
title: "Spike: what bit-for-bit transcendentals cost across Cesium IR's evaluators, and how others do it"
kind: work
state: dropped
reason: "Closed on the owner's word (2026-11-28) without merging: under CS-1458 and CS-1462, discrete results go from the CPU to the GPU as tables. Its findings (Dyno runs 2026-11-26T01-12-13-855Z-apple-metal-3 and 2026-11-26T01-23-16-343Z-apple-metal-3) are recorded in CS-1414. Branch hitld/CS-1413-bitforbit-spike stays."
created: 2026-11-25
project: CS-10
---

> **Planned at the owner's word (2026-11-25).** Asked whether every CPU evaluator of Cesium IR must agree bit for bit on transcendental functions, the owner said: "i think we need a spike here, how much slower is bit for bit everywhere? what external examples do we have here to show us best paths forward? i know beyond all reason, for example, does a bunch of bit accurate stuff for its multiplayer synchronization approach. check it out".

## Done when

- For sin, cos, tan, exp, log, pow and atan2, in float32 and float64, the spike measures, in Dyno and cited by run ID: a correctly rounded library (for example CORE-MATH or RLIBM) against the platform's libm in Rust, natively and as WebAssembly; the TypeScript evaluator calling that WebAssembly against `Math`; and throughput on a realistic style workload, call overhead included.
- It reports how often today's evaluators disagree, and whether a threshold test on a transcendental flips between them.
- It recommends an answer to the owner's open question, with the costs, and names any new dependency it would need.

## What the external research found (2026-11-25, public sources)

- Lockstep games and physics engines that stay bit for bit across machines all run one fixed software math library on every target, never the platform's: Beyond All Reason's Recoil engine (streflop, a port of GNU libm, built SSE-only with no fused multiply-add, and a CI test comparing 2.6 billion results between x86-64 and ARM64), Box2D v3, Rapier (the pure-Rust `libm` crate, WebAssembly included), Factorio and Java's StrictMath.
- Correctly rounded libraries agree by construction. CORE-MATH's published throughput puts them at about 0.4× to 2× glibc's cost per call, in float32 and float64 alike, with rare slow paths bounded at 10× to 20× (LLVM libc). That is a small factor, not the 5× to 10× of earlier libraries.
- Browsers disagree today: ECMAScript leaves `Math.sin` and the rest unspecified, and V8, SpiderMonkey and JavaScriptCore use different implementations. WebAssembly arithmetic is deterministic apart from NaN bits and relaxed SIMD, and it has no deterministic fused multiply-add.
- Likely cheapest path, for the spike to test: one correctly rounded library in the Rust reference, natively and as WebAssembly with no fused multiply-add, and the TypeScript evaluator calling it in batches (a call costs about 3 to 4 ns) instead of `Math`.
- Not found: correctly rounded math measured in WebAssembly, and any correctly rounded library in JavaScript. The spike measures the first.
