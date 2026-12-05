---
id: CS-1459
title: "Design: restructure the Cesium IR plans around WGSL as the engine's input, Slang for authoring, and a private lowering inside cesium-runtime"
kind: work
state: done
created: 2026-11-27
project: CS-10
needs: [CS-1458]
claimed_by: orch-11-CS-1459
touches: [docs/design, docs/superpowers/plans, handbook/src/tabs]
---

> **Committed by the owner (2026-11-27), through CS-1458:** "let's update our plans". Source: the main session's discussion of CS-1454, CS-1455 and CS-1458.

Everything Cesium IR's plans assumed about a public, versioned IR changes. This item writes the new structure down and says what happens to each item, before any of them is built on the old shape. Until it merges, the unstarted items it covers wait on it.

## Done when

- **A design note** in `docs/design/` gives the new structure, as CS-1458 records it:
  - WGSL is the engine's input for styling and shading. Slang is the authoring format, compiled offline.
  - The engine links by name and writes each renderer's code. GLSL for WebGL 2 is written inside the engine, privately, with naga loaded at run time to translate hook functions. The note says how a hook function gets through naga, which writes whole programs (for example, wrapped in a stub entry point), and names the spike that confirms it.
  - What cesium-runtime hands the engine: WGSL, CustomShader-shaped declarations (attributes, metadata, instances, uniforms and textures), and data buffers, including per-feature tables. Which of these are new beside today's `CustomShaderOptions`.
  - **Inside cesium-runtime:** the front ends, and the small private Rust tree they lower to. The note covers:
    - how the tree is evaluated on the CPU, by columns over feature tables, returning typed arrays and never one call per feature;
    - how it's written as WGSL, and as GLSL for CesiumJS 1.x (CS-1439);
    - where the existing TypeScript code goes (the IR's evaluator and emitters, `residual.ts`, `df64Wgsl.ts`, `compile.ts`): ported, kept or retired.
  - **WESL:** its import and `@if` syntax for modules people write, with linking at build time or in cesium-runtime, and what a measurement of its JavaScript linker would need to show.
  - The path tracer's materials as WGSL entry points, and naga's writers for native targets (CS-1455, CS-1456).
  - What stays true from `core-ir.md`: bounded loops, clamped indices, stated precision, and readback tests between the CPU evaluator and each writer.
- **Every affected item gets a disposition:** each open item in Cesium IR (CS-10) and the other items that name Cesium IR, Slang, WGSL, GLSL or naga. Each is kept as it is, rescoped with a new done-when, merged into another item, or dropped, with one line of reason.
  - Items with branches in flight are covered too, each with what happens to its branch: CS-55, CS-56, CS-1205 (with CS-1386), CS-1407, CS-1413 and CS-1438.
  - The table goes in the note, and the main session applies it after the merge.
- **The documents it supersedes** are amended or marked superseded in the same change: `core-ir.md`, `docs/design/ir-composition.md`, `docs/design/shaders.md`'s custom shader section, the Cesium IR plan (`docs/superpowers/plans/2026-11-13-cesium-ir.md`), and the WebGL 2 plan's shader routes (`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`).
- **The handbook tab** that describes Cesium IR is updated in the same change, with its "checked" date and status.
- **Slang is the expressive styling language** (CS-1462): a style implements an interface such as `show()`, `color()` and `width()`. Its discrete results reach the CPU through an interpreter over naga's IR, pending CS-1463's spike, with GPU readback as the fallback. The note designs against that.
- **Decisions for the owner** come back as decision items, and the note settles none of them. One is already answered: CS-1460 accepts hand-written WGSL from pages, validated through the naga the engine loads anyway (it parses and validates, and checks constant loop bounds and clamped buffer indices). It also accepts WGSL a page produces at run time with Slang's WebAssembly compiler, which the page loads itself, as `examples/slang-playground` does. The note designs that validation and says where it runs.

## Note (2026-12-05, superseded in part)

The GLSL writer for 1.x this mentions is dropped: the owner answered that no shader code goes through cesium-runtime to any renderer, 1.x included (CS-1778, and "Yes, 1.x too" on CS-1439). CS-1643 merges with its WGSL writer only.
