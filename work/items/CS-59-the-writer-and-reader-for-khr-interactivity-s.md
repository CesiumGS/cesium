---
id: CS-59
title: "A `KHR_interactivity` reader as a cesium-runtime front end: a glTF's math and type nodes lower to the private tree"
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-1459, CS-1643]
touches: [cesium-runtime/**]
---

A `KHR_interactivity` reader, later, as a cesium-runtime front end (the owner's CS-1538 B). The writer and the `BENTLEY_interactivity_ir` vendor extension are dropped: nothing outside the engine reads our form. It takes CS-60's tables.

**Proposal** (CS-686). Source: the WGSL restructure (`docs/design/wgsl-input.md`, section 12.3), 2026-11-29. Why now: nothing yet. It stays proposed until a glTF file that carries a math graph needs it, and it needs F3 (the private tree) once filed. Decider: the owner.

## Done when

- A glTF's `KHR_interactivity` math and type nodes, with variables as inputs, lower to cesium-runtime's private tree.
- Flow, pointer, animation and event nodes are refused, with the node index named.
- A file's array variables, where they occur, map onto uniform arrays or per-feature tables (CS-60, merged here).
- Files are checked against the spec's JSON schemas.

## Plan

`docs/design/wgsl-input.md`, sections 6.1 and 12.3.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): a reader only, later, as a cesium-runtime front end (CS-1538 B); back to proposed.

## Note (2026-12-04, alpha.1)

Committed into CS-1771 (cesium-runtime styling and shading: the later work) in alpha.1, on the owner's word, triaging proposals left waiting.

## Note (2026-12-05, application functions)

The owner chose `KHR_interactivity` graphs as the form for application curvilinear functions in cesium-runtime's reference-frame graph (CS-1935, CS-1926). This reader is how they reach the runtime, so CS-1935's design may bring it forward and add what functions need (a container outside a glTF, bounded iteration).
