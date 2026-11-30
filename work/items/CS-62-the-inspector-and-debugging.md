---
id: CS-62
title: The inspector and debugging
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-51, CS-1459]
touches: [packages/next/widgets/inspector.ts]
---

The inspector and debugging, for the WGSL input. Needs CS-51.

## Done when

- The inspector shows a stage's WGSL and declarations, its linked and per-renderer code, and refusals with their spans. For a style it also shows the tree's listing and a picked feature's CPU values.
- It shows each of these for a styled tileset, a warped route and a MaterialX material.
- Its page passes the UI checklist in `AGENTS.md` (both themes, 380 px, keyboard, reduced motion, clean console).

## Plan

`docs/design/wgsl-input.md`

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the same three subjects and UI checklist, over WGSL, declarations and the runtime's tree.
