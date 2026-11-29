---
id: CS-1535
title: Does the route compiler (compile.ts, residual.ts, df64Wgsl.ts) stay a private TypeScript compiler or port into cesium-runtime's tree?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: C
answered_at: 2026-11-29T16:26:07.972Z
answered_via: question-tool
answered_by: owner
---

## Question

The route compiler turns transform routes into GPU code (`compile.ts`, `residual.ts`, `df64Wgsl.ts`). Under CS-1458, what happens to it?

Raised by CS-1459's restructure design (`report-CS-1459.md`), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. It stays a private TypeScript compiler, for good.
- B. It ports into cesium-runtime's private tree now.
- C. It stays for now, and the question is asked again once the tree's evaluator and writers pass the readback tests and Dyno shows per-draw centers through WebAssembly are no slower.

Recommended: C.

## Answer

Recorded in the front matter. The owner chose "Stay, ask again later (Recommended)".
