---
id: CS-1825
title: "cesium-runtime's math crate: ellipsoids, local frames and the math module, with a vector record that 2.0's TypeScript is checked against"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1821]
---

> **Source:** CS-1783's design, `docs/design/cesium-runtime-shared-math.md`, section 12, with the owner's answers on 2026-12-05.

## Done when

- One math crate in cesium-runtime holds ellipsoid conversions (with 2.0's height correction) and local frames, using pxfm for transcendentals, used inside the runtime's jobs.
- A vector record the runtime writes checks 2.0's TypeScript math against it in 2.0's tests, and a difference fails naming the function and input.
