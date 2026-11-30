---
id: CS-65
title: Textures and samplers
kind: work
state: dropped
reason: "Merged into CS-372 (docs/design/wgsl-input.md §12). WGSL has textures; more texture kinds are CS-372's, and the notes on explicit level of detail go to CS-1426."
created: 2026-11-13
project: CS-10
needs: [CS-56, CS-64, CS-1459]
touches: [packages/next/src/ir/**]
---

Textures and samplers: the first of the gaps after CS-56 and noise (CS-64), in the owner's order (textures and samplers, matrices, screen-space derivatives, general bounded loops, structs). Each needs the one before it.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. For textures:

- A texture is a typed opaque handle that carries its sampler state: filtering, addressing (clamp, wrap or border) and coordinate mode. The engine maps the handle to what the device supports: arrays or atlases on WebGPU, which has no bindless textures.
- The level of detail is explicit except at the per-sample rate. Implicit sampling is allowed only where screen-space derivatives exist (CS-67). Elsewhere a program gives the level or the gradients: per element, in data stages, and in the path tracer, where they come from the ray's footprint (`docs/superpowers/specs/2026-11-25-path-tracer-design.md`).
- Every read is defined. Out-of-range coordinates follow the addressing mode. A texture that isn't resident yet gives a defined result plus a residency flag, the stated-accuracy rule applied to textures.
- User IR only reads textures. Writes happen only as a stage's declared outputs.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
