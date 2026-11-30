---
id: CS-1401
title: A Slang front end into Cesium IR
kind: work
state: dropped
reason: "Dropped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): superseded by CS-1458 and CS-1460: Slang reaches the engine as WGSL. The CPU half of Slang styles is CS-1463."
created: 2026-11-25
project: CS-10
needs: [CS-1400, CS-57, CS-58, CS-1435, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1400:** "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)". Slang emits SPIR-V, so this reuses the SPIR-V bridge the WGSL front end (CS-58) builds; the executor says whether Slang goes to SPIR-V directly or through WGSL.

## Done when

- A user's Slang function lowers into Cesium IR at build time (`scripts/slangShader.mjs` and CS-373's CLI emit IR, not WGSL) and at runtime (lazily, as runtime Slang loads today), with every IR pass: CPU evaluation, autodiff, intervals, literals to uniforms, and the WebGL 2 renderer.
- What the IR can't yet express is refused with a diagnostic that names the construct, its span and the gap-list item that will add it.
- The spike's functions and the engine examples' custom shaders lower and evaluate exactly against their float64 forms.

## Note (2026-11-25)

The Slang front end is its own crate in the runtime workspace, depending only on cesium-ir (CS-1434, CS-1435).

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
