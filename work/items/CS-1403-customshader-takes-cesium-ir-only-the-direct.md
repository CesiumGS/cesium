---
id: CS-1403
title: CustomShader keeps WGSL as its validated input, and fromSlang takes a compiler the page makes
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-58, CS-1459]
---

> **Committed by the owner (2026-11-25), through CS-1400:** "let's just use this to drive IR features, i don't want a Slang back door into the system here, instead, the IR should support Slang and we remove the Slang direct input into the engine (Slang inside is still ok)". Removing the direct path is a public API change, so it lands before beta.1's freeze.

## Done when

- `CustomShader` keeps WGSL as its input, validated (CS-58).
- `CustomShader.fromSlang(source, { compiler, ...declarations })` takes a compiler the page made. It no longer starts a worker or loads anything (`docs/design/wgsl-input.md`, section 3.3).
- The Slang compiler, its worker and its IndexedDB cache move out of `@cesium/core`'s main entry into an entry point of their own, `createSlangCompiler({ url, cache })`; `slangUrl` becomes its `url`. A page that never imports it carries none of it, not even a lazy chunk.
- `examples/slang-playground` and the custom shader example move to it. The playground shares one compiler with its language server where it can.
- Time reaches user shaders only through declared viewer inputs (the owner's CS-1247); today's `fsInput.time`, `vsInput.time` and `${view.time}` go.
- It is a public API change before beta.1: `npm run surface` is run and `api/surface.txt` committed with it.

## Note (2026-11-25)

~~It also needs CS-55 (styles move onto Cesium IR): FeatureStyle hands IR programs to the custom-shader stage, never WGSL text, so styles keep working when the direct inputs go (CS-1407).~~ Struck on 2026-11-29: CS-55 closed unmerged, and WGSL stays the input, so styles keep working without it.

## Note (2026-11-25, CS-89)

~~CS-89 gives `CustomShader.fromSlang` a temporary `jobs` option, so the Slang compiler worker is kept and reused (the owner: "Yes, until CS-1403"). It is marked deprecated and is removed here with `fromSlang`. CS-1401's runtime Slang-to-IR helper takes `jobs` from then on.~~ Struck on 2026-11-29: `fromSlang` stays and takes a compiler the page made, so the `jobs` option goes here; CS-1401 is dropped.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): WGSL stays the input, validated, and the Slang compiler moves to a page-loaded entry point. CS-89's temporary `jobs` option goes here, since the page's compiler owns its worker. It no longer needs CS-1401.
