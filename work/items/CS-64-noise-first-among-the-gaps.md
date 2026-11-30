---
id: CS-64
title: Noise as a WGSL library module, imported with WESL's syntax and linked at build time
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-50, CS-51, CS-52, CS-1459]
---

Noise as a WGSL library module, first for MaterialX (amended at the MaterialX review). Needs CS-50, CS-51 and CS-52.

## Done when

- Noise is a WGSL library module, imported with WESL's syntax and linked at build time (`docs/design/wgsl-input.md`, section 7).
- It matches MaterialX's noise nodes by GPU readback.

## Plan

`docs/design/wgsl-input.md`, section 7.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): noise is a WGSL module, not an IR gap.
