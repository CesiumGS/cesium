---
id: CS-57
title: naga at one pinned version in cesium-runtime's workspace, built natively for build-time translation and as the lazily fetched shader module
kind: work
state: done
created: 2026-11-13
project: CS-10
needs: [CS-1459]
claimed_by: orch-11-CS-57
---

naga at one pinned version in cesium-runtime's workspace: built natively for build-time translation (CS-32), and as the shader module the engine fetches lazily (`docs/design/wgsl-input.md`, section 4.3). Not "development and CI only".

## Done when

- One naga version is pinned in cesium-runtime's workspace. It is built natively for the build-time translation of the engine's WebGL 2 entry points (CS-32), and as the shader module's WebAssembly (`docs/design/wgsl-input.md`, section 4.3).
- CI builds both from a clean checkout.
- The shader module's size is recorded, brotli, and its first load is measured in Dyno (CS-1433).
- `checkBundle` shows naga only in the shader module's own lazy module, never in the default load.
- naga-wasm leaves the development dependencies once the pinned build replaces its uses.

## Files

- cesium-runtime's workspace: the shader module's crate

## Plan

`docs/design/wgsl-input.md`, sections 4.3 and 5.

## Note (2026-11-26)

~~Through CS-1454 (answer C), naga gains one use beyond "development and CI only": its writers for native targets, behind Cesium IR's back-end seam, in a crate loaded lazily (a cargo feature in native builds, a separate WebAssembly module in the browser). CS-1455 builds it.~~ Struck on 2026-11-29: the seam takes linked WGSL, not Cesium IR (CS-1455, rescoped), and naga's native writers are a cargo feature of the shader module.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the pinned naga serves build-time translation and the lazily fetched shader module, not development and CI only.

## Note (2026-12-05, built)

naga was already one pin, `=30.0.2` with `wgsl-in` and `glsl-out`, in `crates/shader` (no crate or feature added). It is now built two ways from that pin: natively as `cesium-shader-cli` (build-time translation, CS-32), and as `wasm/cesium_shader.wasm` with its loader, `cesium_shader.js` (committed, built by `cesium-runtime/scripts/build-shader.mjs`). CI's `runtime` job builds both from a clean checkout, after a `cargo fetch --locked`, which the job lacked: its `--offline` steps had no crates to read on a clean runner. The module is 1,010,059 bytes, 274,138 bytes brotli (quality 11), recorded in `wasm/cesium_shader.size.json` and checked by `test/shaderModule.test.ts`. `checkBundle` holds naga to that one file in every build checkBundle makes and the loader to a lazy chunk. naga-wasm left `package.json` and the lockfile; the emitter tests, `nagaVertex.ts` and the irGlsl page use the shader module (`test/shaderModule.ts`).

Question for the owner: how does this item close? Nothing in the engine loads the shader module yet (the loader and its checks are CS-58), so there is no first load to time here. CS-1433's done-when already includes the shader module's first load.

- (a) Close CS-57, and move the shader module's first-load measurement to CS-58, which makes the first load happen, removing that clause from CS-1433. Recommended.
- (b) Close CS-57, and leave the clause on CS-1433, noting it waits for CS-58 and isn't an alpha.1 gate.
- (c) Keep CS-57 open.

This item stays open until the owner answers.

## Result

The owner answered CS-1901 on 2026-12-07 (2026-12-08T00:21:29Z): "A: merge; first load to CS-58 (Recommended)". CS-57 closes; the shader module's first-load measurement moves to CS-58, which makes the first load happen, and leaves CS-1433.

naga moved to `=31.0.1` on main with CS-1909, the version wgpu 31.0.1 brings, so the merge of main takes that pin: still one naga in the workspace, built both ways. The rebuilt shader module is 1,048,151 bytes, 283,870 bytes brotli (quality 11), in `wasm/cesium_shader.size.json`.
