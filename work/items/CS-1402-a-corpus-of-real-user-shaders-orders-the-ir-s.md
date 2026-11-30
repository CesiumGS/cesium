---
id: CS-1402
title: A corpus of real user shaders, compiled to WGSL, ratchets through the validation, linking and naga's GLSL
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1459, CS-58]
---

> **Committed by the owner (2026-11-25), through CS-1400:** "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)". The IR's gap list (CS-64 to CS-69: noise, textures and samplers, matrices, derivatives, bounded loops, structs) was ordered by judgment on 2026-11-13. This orders it by what real user shaders need.

## Done when

- A corpus of real user shaders is gathered: 1.x's `CustomShader` gallery examples, 2.0's examples' custom shaders, and the custom shaders in this repository's tests. Each is written in Slang and compiled to WGSL.
- Each one runs through the validation (CS-58), the engine's linking and naga's GLSL, and the result is recorded: passes, or refused by which rule.
- The corpus becomes a test that ratchets toward every shader passing.
- Its styles are classed against CS-1463's interpreter subset.
- The Slang and WGSL grammars are examined alongside the corpus (the owner, 2026-11-25). Each construct (types, control flow, built-in functions, resources, generics and interfaces) is classed as accepted by the validation, refused by a rule (for example, unbounded loops in content), or outside CS-1463's subset, with the reason. The classification is a table in `docs/design/wgsl-input.md` that says what the validation accepts, each row citing its grammar's source and the date it was read.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the corpus ratchets through the validation, not an IR gap list. It needs CS-58, not CS-1401.
