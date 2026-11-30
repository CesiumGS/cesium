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
