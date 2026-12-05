---
id: CS-1791
title: "Which viewer other than 2.0 first loads cesium-runtime's decoded tiles through the same interface?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "CesiumJS 1.x, after CS-1439"
answered_at: 2026-12-05T02:49:41Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.5 (`docs/design/outside-sources-in-cesium-runtime.md`, section 10.4).

## Options

- A. A native test host: CS-1781's C test program loads the same decoded tiles through the C interface (offered as the recommendation in session).
- B. CesiumJS 1.x, through the runtime's WebAssembly jobs and a content codec in 1.x's existing hook, after CS-1439 designs how 1.x loads and pins the runtime (the note's recommendation).
- C. Cesium Native, through the C interface, in the parallel project.

## Answer (the owner, 2026-12-05)

"CesiumJS 1.x, after CS-1439". 1.x loads the decoded tiles through a content codec in its existing hook, as its first dependency on cesium-runtime, once CS-1439 designs how 1.x loads and pins it. This asks the CesiumJS team to take cesium-runtime's WebAssembly package. CS-1754's c4 is met by 1.x.
