---
id: CS-1435
title: The workspace splits into cesium-ir and cesium-runtime, with each language front end its own crate
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1434, CS-1324, CS-1208, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1434: "Yes, that layout".**

## Done when

- The Rust workspace (CS-1324) has a `cesium-ir` crate with the format, its spec, the conformance vectors (CS-1208), the checking reader, the reference evaluator and the WGSL and GLSL emitters. It imports nothing else of ours.
- The runtime's crates (the plan format, the styling runtime, data stages and decoders) depend on `cesium-ir`. Each language front end is its own crate depending only on `cesium-ir`: the 1.x styles, MapLibre expressions, the experimental language, and the Slang and WGSL shader front ends (CS-1401).
- A check enforces the layering: no crate depends upward, and no front end depends on the runtime.
- Both READMEs say each part is designed to move to its own repository, cesium-ir first, as reusable on its own. The top-level README says the same.
- Where the TypeScript IR code (`packages/core/src/ir`) goes, beside `cesium-ir` as TypeScript or as the Rust reference in WebAssembly, follows the bit-for-bit decision (CS-1414). Until then it stays in `@cesium/core`, behind a package-name import.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
