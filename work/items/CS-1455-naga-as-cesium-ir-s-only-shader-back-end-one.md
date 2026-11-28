---
id: CS-1455
title: "Cesium IR's shader back-end seam: our emitters for the browser and 1.x, naga loaded lazily for native targets"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1454, CS-1435, CS-57, CS-1459]
---

> **Committed by the owner (2026-11-26), through CS-1454's answer C:** "the seam with our emitters, and can we lazy load naga in the rust modules? native viewers will be a fast follow here so would be good to build the architecture with that in mind." Source: CS-1438's design note and its review.

## Done when

- **The seam.** In the `cesium-ir` crate, a back end takes linked Cesium IR and a target. It returns text (WGSL, GLSL ES 3.00, or one GLSL function for CesiumJS 1.x) or a module object (naga's module, which wgpu takes directly on native, with no text step). Linking stays in Cesium IR, by name, before any back end runs (CS-1422), so no back end links.
- **Our emitters behind it.** The WGSL and GLSL function emitters (CS-51, CS-52) move behind the seam, ported to Rust in `cesium-ir`, and keep passing their readback tests. They stay the browser's default and the 1.x path.
- **naga behind it, loaded lazily.** naga's lowering and writers live in a crate of their own.
  - Native builds take that crate as a cargo feature.
  - In the browser it is a separate WebAssembly module, fetched on first use only and never by `Engine.create`'s default load. `checkBundle` shows the default bundle without naga.
  - The design says how linked IR crosses into that module (two WebAssembly modules share no memory, so it crosses in a compact serialized form of Cesium IR), and how a page asks for naga's path.
- **Ready for native viewers**, a fast follow (the owner, 2026-11-26). A cargo test lowers the shader corpus (CS-1402) through naga, validates it, and writes Metal, HLSL and SPIR-V output without errors, so the native path works before a native viewer exists. Nothing in the seam assumes a browser: no JavaScript types and no text-only output.
- **naga as CI's cross-check.** CI runs naga's validator over every output of our emitters, beside the readback tests. Where both write GLSL, it compares naga's with ours.
- **The cost, measured in Dyno and cited by run ID:** the default bundle's size against the commit before, the per-edit compile time of our emitters, and the lazy naga module's size and first-load time. The result goes to the owner even if it passes.
- **naga's open issues** that the native path hits (int-vector select, bool-vector `&&` and `||`, matrix stride and offsets in uniform blocks, packing, texture clamping) are tracked, each with its workaround or upstream fix.
- **The decisions this touches:** `core-ir.md` gains the seam and the lazy naga module, beside decision 4 and finding 6, which stand. CS-57's "development and CI only" is amended to add naga's native writers, loaded lazily.
- **naga upgrades:** a gate that runs the readback tests, the corpus test and the Lab parity suites.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
