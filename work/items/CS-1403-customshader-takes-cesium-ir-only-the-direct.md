---
id: CS-1403
title: "CustomShader takes Cesium IR only: the direct Slang and WGSL inputs are removed"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1401, CS-58, CS-55, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1400:** "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)". Removing the direct path is a public API change, so it lands before beta.1's freeze.

## Done when

- `CustomShader` takes Cesium IR (from the Slang or WGSL front ends, or built directly) and nothing else. `CustomShader.fromSlang` and raw WGSL input are removed, and the loop guard on those paths (CS-1029) is no longer needed.
- Every example and test that used the direct paths moves to the IR path, and the handbook and `core-ir.md` say user shader code enters only through the IR.
- The engine's own Slang shaders and render features' internal Slang are unaffected ("Slang inside").
- Users get a convenient runtime path (the owner, 2026-11-25): a small public helper that fetches the Slang compiler's WebAssembly (from a URL the app gives, or a documented default), compiles Slang source to Cesium IR, and hands the result to `CustomShader`. It loads lazily, as runtime Slang does today, so a page that never compiles Slang never fetches it. An example shows the runtime path and the build-time path (CS-373) side by side.
- Today's user-facing `fsInput.time`, `vsInput.time` and `${view.time}` go with the direct inputs; time reaches user shaders only as CS-1407's declared inputs (the owner's CS-1247).

## Note (2026-11-25)

It also needs CS-55 (styles move onto Cesium IR): FeatureStyle hands IR programs to the custom-shader stage, never WGSL text, so styles keep working when the direct inputs go (CS-1407).

## Note (2026-11-25, CS-89)

CS-89 gives `CustomShader.fromSlang` a temporary `jobs` option, so the Slang compiler worker is kept and reused (the owner: "Yes, until CS-1403"). It is marked deprecated and is removed here with `fromSlang`. CS-1401's runtime Slang-to-IR helper takes `jobs` from then on.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
