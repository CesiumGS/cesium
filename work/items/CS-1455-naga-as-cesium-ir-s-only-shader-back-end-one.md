---
id: CS-1455
title: "The engine's back-end seam: linked WGSL and a target in, each renderer's code out, with naga in the shader module"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1454, CS-1435, CS-57, CS-1459]
---

> **Committed by the owner (2026-11-26), through CS-1454's answer C:** "the seam with our emitters, and can we lazy load naga in the rust modules? native viewers will be a fast follow here so would be good to build the architecture with that in mind." Source: CS-1438's design note and its review.

## Done when

- **The seam.** The engine's back end takes linked WGSL and a target (`docs/design/wgsl-input.md`, sections 5.1 to 5.3). WGSL passes through for WebGPU. GLSL ES 3.00 comes from naga in the shader module for WebGL 2 (section 5.2). Metal, HLSL and SPIR-V come from naga's writers for native targets, as a cargo feature of the shader module, never in the browser's default load. Linking stays the engine's, by name, before any back end runs.
- **Ready for native viewers**, a fast follow (the owner, 2026-11-26). A cargo test runs the shader corpus (CS-1402) through naga, validates it, and writes Metal, HLSL and SPIR-V output without errors, so the native path works before a native viewer exists. Nothing in the seam assumes a browser.
- **The cost, measured in Dyno and cited by run ID:** the default bundle's size against the commit before, and the shader module's size and first-load time. The result goes to the owner even if it passes.
- **naga's open issues** that the paths hit (int-vector select, bool-vector `&&` and `||`, matrix stride and offsets in uniform blocks, packing, texture clamping) are tracked, each with its workaround or upstream fix.
- **naga upgrades:** a gate that runs the readback tests, the corpus test and the Lab parity suites.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the seam takes linked WGSL, not Cesium IR; our emitters are no longer behind it. The native corpus test, the costs in Dyno, naga's tracked issues and the upgrade gate stay.
