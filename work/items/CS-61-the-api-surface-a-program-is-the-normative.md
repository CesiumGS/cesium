---
id: CS-61
title: "The API surface: `CustomShader` takes WGSL with its declarations (per-feature tables, output rates, viewer inputs, uniform arrays)"
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-58, CS-1459]
touches: [packages/next/src/scene/CustomShader.ts, packages/next/src/index.ts, packages/next/api/surface.txt]
---

The API surface for the WGSL input (`docs/design/wgsl-input.md`, section 3.1). Needs CS-58.

## Done when

- `CustomShader` takes WGSL and section 3.1's declarations: per-feature tables, output rates, viewer inputs and uniform arrays.
- `view.support` reports refusals by rule.
- `npm run surface` shows the new entry points.
- The import-boundary test enforces the rules.
- Every example uses the public forms.
- The handbook's shading and architecture tabs describe the contract, with their "checked" dates and statuses updated.

## Plan

`docs/design/wgsl-input.md`, section 3.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the surface takes WGSL and its declarations; it needs CS-58, not CS-49 or CS-56.
