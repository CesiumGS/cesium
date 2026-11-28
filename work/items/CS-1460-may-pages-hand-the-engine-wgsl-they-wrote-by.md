---
id: CS-1460
title: May pages hand the engine WGSL they wrote by hand, or only WGSL that cesium-runtime and slangc produce?
kind: decision
state: done
created: 2026-11-27
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-28T04:02:06.818Z
answered_via: main-session
answered_by: owner
---

## Question

Under CS-1458, WGSL is the engine's input. May a page hand the engine WGSL it wrote by hand, or only WGSL that cesium-runtime and slangc produce? Raised by the chief of staff on 2026-11-27, for CS-1459's design.

## Options and recommendation

- A. Yes, validated. Hand-written WGSL is accepted after a check through the naga the engine loads anyway: it parses and validates the code, and checks that every loop has a constant bound and every buffer index is clamped. On WebGL 2 the same naga translates it.
- B. Only produced WGSL: from cesium-runtime, and from slangc offline.

Recommended by the chief of staff: A.

## Answer

Recorded in the front matter. The owner, on 2026-11-27: "yes, validated. and wgls could be produced at runtime with the slang wasm compiler, as in our slang playground example".

So a page may also produce WGSL at run time with Slang's WebAssembly compiler, which the page loads itself, as `examples/slang-playground` does. That WGSL goes through the same validation, and the engine still doesn't carry the Slang compiler (CS-1458).
