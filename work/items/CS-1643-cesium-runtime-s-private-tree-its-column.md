---
id: CS-1643
title: cesium-runtime's private tree, its column evaluator, and its WGSL and 1.x GLSL writers, with readback tests
kind: work
state: planned
created: 2026-11-29
project: CS-10
needs: [CS-1435]
---

## Done when

- cesium-runtime has its private expression tree, a column evaluator over feature tables, and writers for WGSL and for 1.x's GLSL, as sections 6.2 to 6.4 of `docs/design/wgsl-input.md` say.
- Readback tests show the CPU evaluation and the GPU output agree for each writer.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F3), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

It takes a provisional math module; CS-1414's answer later replaces it (section 12.6). On alpha.1's path through CS-1342 and CS-1170.

## Note (2026-11-30, run-time validation as a second line)

The owner answered CS-1686 A: the writer's output is validated again at run time by CS-58's checks. The writer still bounds loops and clamps indices by construction, and its tests still run every output through the checks; run-time validation catches a writer bug, it doesn't replace them.

## Note (2026-12-04, transcendentals)

The owner answered CS-1414: bit for bit on the CPU through pxfm. The runtime's single module for transcendentals uses pxfm (pinned, license and maintenance checked before it's added), not Rust's own f64 functions, with CORE-MATH as the test oracle. Its native and WebAssembly builds agree bit for bit; the GPU stays free.
