---
id: CS-1641
title: "Spike: a hook function through naga's GLSL writer by a stub entry point, drawn on WebGL 2"
kind: work
state: planned
created: 2026-11-29
project: CS-10
needs: [CS-1459]
---

## Done when

- A hook function goes through naga's GLSL writer by a stub entry point and draws on WebGL 2, as section 5.2 of `docs/design/wgsl-input.md` lays out.
- Dyno measures the shader module's size and the time per hook.
- The report says whether textures go in as parameters or as named globals, and where the three naga issues in section 5.2 stand.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F1), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

It feeds CS-39 (styles and warps on WebGL 2).
