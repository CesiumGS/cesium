---
id: CS-1454
title: Does naga become Cesium IR's only shader back end in production?
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-26T03:16:22.238Z
answered_via: question-tool
answered_by: owner
---

## Question

Does naga become Cesium IR's only shader back end in production builds? Raised by CS-1438's design note (build or reuse across the Cesium IR stack), with its figures checked by a read-only review, relayed by orch-11 on 2026-11-26.

The checked figures:

- naga's validator plus its WGSL and GLSL writers cost 127 KB brotli (naga 30.0.2). With the WGSL reader, the WebGL 2 cost is about 230 to 330 KB, loaded in every `Engine.create`, and the time per edit is unmeasured. Our two function-level emitters are about 6 KB.
- In the trial, naga matched our maximum errors in all 81 cases, but only in the vertex stage, for float math, on one device, parsing our WGSL rather than lowering from Cesium IR.
- naga writes whole programs with its own names, where our emitter writes one function the engine splices in. It has no GLSL ES 1.00, so nothing for WebGL 1.
- Open naga issues hit the gap list's next items: int-vector select, bool-vector `&&` and `||`, matrix stride and offsets in uniform blocks, packing functions, and texture clamping.
- CesiumJS 1.x (CS-1439) needs a GLSL function it can splice into its own shader text, which naga can't write.

## Options and recommendation

- A. naga as the only back end in production now, with our emitters retired. Answers for 1.x and WebGL 1 are still needed. It reverses `core-ir.md`'s decision 4 and finding 6, and CS-57's "development and CI only".
- B. Keep our function-level emitters, ported to Rust in cesium-ir, with naga in CI and in the lazy front ends.
- C. B now, with naga in CI as a validator and GLSL cross-check, naga's readers in the front ends, and its native writers when a native host needs them. Ask A again after a Dyno measurement, answers for 1.x and WebGL 1, and a lowering that passes the readback tests.

Recommended (the reviewer, orch-11 and the chief of staff): C.

## Answer

Recorded in the front matter. The owner chose A: "naga only, now".
