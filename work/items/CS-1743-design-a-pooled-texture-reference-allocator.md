---
id: CS-1743
title: "Design: a pooled texture-reference allocator behind the bindless seam, so imagery and materials outgrow one texture array's layer cap"
kind: work
state: done
created: 2026-12-04
project: CS-17
claimed_by: orch-11-CS-1743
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

## Result (2026-12-05)

The design is `docs/design/texture-reference-pool.md`. Globe imagery reaches past one texture array through a pool behind one sampling function, `imageryTexture(ref, uv)`, with references in the records; memory stays inside the host's budget, and past the budget a tile draws an ancestor's imagery (CS-1262's B). Pool A's uniformity check is off only on the imagery function (a `@diagnostic` attribute on its declaration, in a hand-written WGSL unit), checked against the WGSL specification and Chrome's compiler. The cost per sample was measured in the Lab spike `spikes/texturePool.ts` on one Apple M2: `2026-12-05T20-43-23-877Z-apple-metal-3`, `2026-12-05T20-43-49-007Z-apple-metal-3` and `2026-12-05T20-41-40-100Z-apple-metal-3` (explicit-gradient and all-arrays variants only).

Two decisions for the owner, to be filed as decision items. Q1's options are called Pool A, B and C so they don't clash with CS-1262's A, B and C.

**Q1** (the owner's: its blast radius, and a change custom shader authors would see). Should globe imagery reach past one texture array, and how? Today one array holds 2,048 slices on the Mac (256 at WebGPU's default limit). Valley ×4 at α 1 needs about 2,330 slices, and ×10 about 11,406. The 1 GiB default budget holds about 3,072 slices with mips.

- **Pool A:** two arrays behind a switch, sampled with implicit derivatives. WGSL's uniformity check is off only on the imagery function, and stays on for the rest of the surface module and for custom shaders. Filtering stays as today, 16× anisotropy included. At the default budget a 2,048-layer device draws about 3,072 slices instead of 2,048, so ×4 fits (512 on a 256-layer device). Cost on one Apple M2, net of the pass's fixed cost: about the same per sample on 64-pixel tiles, and about 3.4× on 16-pixel tiles, which is still less absolute time there. Gross, the 16-pixel pass is under 2×. Not measured: other GPUs, 16× anisotropy's cost, real scenes. It needs one more sampled-texture binding (Q2).
- **Pool B:** an atlas array. No new binding, the cheapest per sample, and 64 slices a layer. Under 16× anisotropy a slice's filter reaches its neighbors at grazing angles, and that image effect isn't measured. Bindless would replace it.
- **Pool C:** no pool. Past one array's layers, tiles draw an ancestor's imagery (CS-1262's B), with no shader change. ×4 draws about one tile in eight from an ancestor.

**Recommendation: Pool A**, with 2 arrays on every device.

**Q2** (contingent on Q1 being Pool A). Where does the second binding come from?

- **(a)** Merge the BRDF table and the sun's light table into one 2-layer `rgba16float` `texture_2d_array`, 256 × 64: the sun table in layer 0 and the BRDF in layer 1. Side-by-side packing would bleed half a texel. `buildSunLight`'s clear (`Sky.ts`) must target only its own layer's view. Glare (`glare.slang`) binds a 2D view of layer 0. This is internal only, and custom shaders keep 2.
- **(b)** Custom shaders keep 1, so a custom shader that reads two property textures fails under the base tier.
- **(c)** A shader variant per limits tier, against the binding-counts-to-a-floor rule.

**Recommendation: (a).**
