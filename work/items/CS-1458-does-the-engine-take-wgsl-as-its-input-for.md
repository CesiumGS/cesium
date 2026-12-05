---
id: CS-1458
title: Does the engine take WGSL as its input for styling and shading, with Slang for authoring and no public Cesium IR?
kind: decision
state: done
created: 2026-11-27
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-28T03:58:40.965Z
answered_via: main-session
answered_by: owner
---

## Question

Cesium IR started as a public intermediate form: front ends lower to it, the engine links it, and our emitters write WGSL and GLSL from it. Does the engine instead take WGSL as its input for styling and shading, with Slang as the authoring format for shading, and Cesium IR no longer a public format?

Raised by the owner on 2026-11-27, in the main session, after CS-1454 and CS-1455.

## Options and recommendation

- A. Restructure around WGSL:
  - **Input and authoring.** WGSL is the engine's input format for styling and shading. Slang is the authoring format for shading that goes into the engine, compiled offline, so no page carries the Slang compiler.
  - **The engine.** It keeps its linking by name and writes WGSL, GLSL or another target for each renderer. GLSL is written inside the engine, privately: on WebGL 2 the engine loads naga at run time and translates hook functions. GLSL never becomes public API.
  - **cesium-runtime** (Rust, compiled to WebAssembly) takes the styling languages (3D Tiles styling, shapefile layers, MVT styles, and a more expressive language for the vector drawing work), brings in the data inputs, and hands the engine WGSL. Its WGSL comes with CustomShader-shaped declarations (attributes, metadata, instances, uniforms and textures) and data buffers, including per-feature tables. It also serves Cesium Native, if Cesium Native is still needed once the 3D Tiles decoder moves into cesium-runtime (CS-1457).
  - **Inside cesium-runtime,** front ends lower to a small, private Rust expression tree. The same tree is evaluated on the CPU, by columns over feature tables in WebAssembly, and written as WGSL, or as GLSL for CesiumJS 1.x.
  - **WESL.** Its import and `@if` syntax is adopted for modules people write, with linking at build time or in cesium-runtime until its JavaScript linker is measured.
- B. Keep the current plan: Cesium IR as the public, versioned format every front end lowers to.

Recommended by the chief of staff: A.

## Answer

Recorded in the front matter. The owner's words, on 2026-11-27:

- "so i think we're back to wgsl as the input format for both styling and shading. I'd say .slang-module would be a better input, but i don't want to carry the slang compiler into every web page that uses this engine. let's think about how to restructure around this: wgsl as the input format, slang as the authoring format for shading that goes into the engine. inside the engine we still do the linking stuff we already do and then emit wgsl or glsl (or somethign else for the path tracer?) for the various rendering backends."
- On cesium-runtime: it is "written in rust and compiled to wasm for cesiumjs 2.0, takes in various styling languages and lowers them to wgsl and the runtime brings in various data inputs and sets uniforms and what not, and the wgsl/data buffers goes to the engine for styling geometry and compositing into the scene", with "a simple 3d tiles styling language front end, a shapefile styling/layers front end, MVT styling language, something more expressive", talking "to both this cesiumjs 2.0 renderer and cesium-native (if that's still needed when the 3d tiles decoder moves into cesium-runtime, too)".
- On a custom IR inside cesium-runtime: "don't want to reinvent the wheel here, seems like rust might be enough with all of its fancy features".
- On where GLSL is written, WESL, and WebAssembly for the CPU side: "yeah, loading naga at runtime should be fine, that's pretty small. otherwise sounds good, let's update our plans". That approves the chief of staff's recommendations: GLSL inside the engine, privately; WESL's syntax with linking at build time or in cesium-runtime; and column-wise evaluation in WebAssembly. It drops the internal GLSL channel from cesium-runtime, since loading naga at run time is acceptable.

Then answered in CS-1460: pages may hand the engine WGSL they wrote by hand, validated, and may produce WGSL at run time with Slang's WebAssembly compiler, as `examples/slang-playground` does.

## Note (2026-12-05, superseded in part)

The GLSL writer for 1.x this mentions is dropped: the owner answered that no shader code goes through cesium-runtime to any renderer, 1.x included (CS-1778, and "Yes, 1.x too" on CS-1439). CS-1643 merges with its WGSL writer only.
