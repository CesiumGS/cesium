---
id: CS-1743
title: "Design: a pooled texture-reference allocator behind the bindless seam, so imagery and materials outgrow one texture array's layer cap"
kind: work
state: planned
created: 2026-12-04
project: CS-17
---

## Done when

- A design note in `docs/design/`, extending `gpu-limits-and-capacities.md` ("Material textures and bindless"). It covers a texture-reference allocator behind the one sampling function (`materialTexture(ref, uv)` and the globe imagery's equivalent): a pool of several texture arrays by size and format class, each up to `maxTextureArrayLayers`, so imagery slices and material textures are no longer capped at one array's layers. Callers see a reference; only the allocator and that function know arrays.
- It says how the shader reaches an array with a bounded choice over a fixed set of bindings, within `maxSampledTexturesPerShaderStage` and the binding budget's `base` tier, and what that costs per sample. It also says how the same interface becomes a resource-table index once WebGPU ships bindless, with no caller change.
- Memory: the pool lives inside the host-owned memory budget (CS-321, CS-322). The note states the bytes per slice by class and what the steep-warp cases need (CS-1262: about 2,330 slices at ×4 and 11,406 at ×10, near 3 GB at 256² RGBA). It also says what gives past the budget. The candidate is an ancestor's imagery (CS-1262's B).
- Eviction and residency: how slices are reused, how a tile that loses its slice falls back, and how it avoids churn.
- WebGL 2: the same interface on its texture limits.
- Measured where a number decides it, in Dyno with run IDs; "can't tell" where not.
- Options with a recommendation. The owner's decisions come back as decision items; the note settles none of them.

## Notes

The owner, 2026-12-04, on CS-1262 (what gives past the imagery slice ceiling): "how might we build a system that doesn't rely on the capped limit? presumably bindless solves this at some point, but can we put something behind that seam to manage the current limitation and make it feel like a bindless interface?" Shown the pooled-allocator idea, the owner chose "Design it first".

Not decided here: the memory budget's ownership (CS-321, decided host-owned); CS-1263 and CS-1264, bugs either way.
