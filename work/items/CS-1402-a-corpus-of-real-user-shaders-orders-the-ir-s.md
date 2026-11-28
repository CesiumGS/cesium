---
id: CS-1402
title: A corpus of real user shaders orders the IR's gap list
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1401, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1400:** "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)". The IR's gap list (CS-64 to CS-69: noise, textures and samplers, matrices, derivatives, bounded loops, structs) was ordered by judgment on 2026-11-13. This orders it by what real user shaders need.

## Done when

- A corpus of real user shaders is gathered: 1.x's `CustomShader` gallery examples, 2.0's examples' custom shaders, and the custom shaders in this repository's tests. Each is written in Slang.
- Each one is run through the Slang front end, and the result recorded: lowers, or refused by which construct.
- The gap list (CS-64 to CS-69) is reordered by how many corpus shaders each item unblocks, with any missing item filed, and the corpus becomes a test that ratchets toward every shader lowering.
- The Slang and WGSL grammars are examined alongside the corpus (the owner, 2026-11-25). Each construct (types, control flow, built-in functions, resources, generics and interfaces) is classed as lowers today, on the gap list, to be added, or refused by design (for example, unbounded loops, which the IR never takes), with the reason. The classification is a table in `docs/design/core-ir.md`, each row citing its grammar's source and the date it was read.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
