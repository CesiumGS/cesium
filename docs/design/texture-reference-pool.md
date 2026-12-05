# A pooled texture-reference allocator behind the bindless seam (CS-1743, design)

**What this holds:** A design for managing texture-array layers behind the bindless seam, so that globe imagery and, later, material textures are not capped at one array's layers. Callers see a reference. Only the allocator and one sampling function know arrays. It extends [gpu-limits-and-capacities.md](gpu-limits-and-capacities.md), "Material textures and bindless", and [risks.md](risks.md), "Bindless textures: not in the PoC, designed for in 2.0".

**Status:** proposed, 2026-12-05. Nothing here is built. The owner's decisions are listed at the end. The note settles none of them.

**Not decided here:** who owns the memory budget (CS-321: the host does); CS-1263 and CS-1264, which are bugs whichever way this goes; any engine implementation.

## 1. The problem: two walls, layers first, then bytes

Globe imagery draws each terrain tile with its own slice: a 256-texel square with its mips, one layer of one `texture_2d_array` per world (`SlicePool`). Every imagery layer composites into it, night lights included, and the surface shader binds it once (group 1, binding 5). Its ceiling is the smaller of the device's `maxTextureArrayLayers` and the 4,095 slices `packImagery`'s 12 bits can name. That is 2,048 on the Mac measured, and 256 at WebGPU's default limit.

CS-1262 found the ceiling at α 1 under a steep curvilinear map. Valley ×4 needs about 2,330 slices and valley ×10 needs 11,406. Lifting the layer ceiling alone doesn't solve ×10, because the bytes don't fit either:

| Case                       | Slices | Base level only | With mips (as stored) |
| -------------------------- | -----: | --------------: | --------------------: |
| The Mac's ceiling today    |  2,048 |          537 MB |      716 MB (683 MiB) |
| Valley ×4, α 1             |  2,330 |          611 MB |      814 MB (777 MiB) |
| The default budget's worth |  3,072 |          805 MB |       1.07 GB (1 GiB) |
| Two arrays of 2,048 layers |  4,095 |         1.07 GB |    1.43 GB (1.33 GiB) |
| Valley ×10, α 1            | 11,406 |         2.99 GB |    3.99 GB (3.71 GiB) |

CS-1262 quoted "near 3 GB" for ×10: that is the base level. With the mip chain the slices are stored with, it is about 4 GB. Today's default budget is 1 GiB (`BudgetArbiter`), which CS-322 replaces with a measured default. So:

- **At ×4 the layer ceiling binds and the bytes fit.** A pool of two arrays holds it in about three quarters of the default budget.
- **At ×10 the bytes bind**, at almost four times the whole default budget for imagery alone. No allocator makes that fit. Something has to give, and the candidate is CS-1262's B: a tile without a slice draws an ancestor's.
- On a 2,048-layer device the layer ceiling stops mattering once the pool holds what the budget allows. One 1 GiB budget's worth is 3,072 slices, so two arrays (4,095 slices) are enough, and three cover budgets up to 2 GiB.

Material textures don't hit this wall today. Each batch binds its own texture set (a bind group), and that has no layer cap. Section 7 covers when materials would join the pool.

## 2. The interface: references, not arrays

The seam already exists: material textures are read only through `materialTexture(m, slot, uv)`, and `test/bindless.test.ts` fails on any other read. Imagery gets the same treatment: one function, `imageryTexture(ref, uv)`, and a test that fails on any other read of the imagery bindings.

- **A texture reference** is an opaque `u32` in a record, as material texture references are today. The allocator decides what it means. Today it would be an array and a layer. With bindless it would be a resource-table index.
- **A class** is a size, a format, a mip count and a wrap mode. Imagery is one class: 256 texels, `rgba8unorm`, 9 levels, clamped. Material classes would be added one at a time (section 7).
- **The allocator** hands out references and takes them back, tells the compositor or uploader where to write (a texture and a layer, for them only), and gets each tick's need from its users, as `SlicePool.demand` does now. It grows by whole arrays, each charged to the budget, and it refuses when the budget refuses (section 4).
- **What callers see doesn't change.** `GlobeImagery` asks for a slice and gets a reference or none, as it gets a slice index or none today. The record's imagery word keeps its meaning: a reference, how many levels up its owner is, and where this tile sits in it.

The reference format inside a record is internal and cheap to change. With two arrays of 2,048 layers, a global index (array × 2,048 + layer) still fits `packImagery`'s 12 bits, short of one slice. Beyond that, the record needs a wider field. The levels-up field could drop from 8 levels to 6, which frees 4 bits, or the reference could move to its own record word. Either is the implementer's call.

## 3. Reaching an array: a bounded choice over fixed bindings

The shader can't index a list of textures before bindless. It picks among a fixed number of bindings. Two pools, and a naive form of the first, were measured (section 6). They are called Pool A and Pool B here, so they don't clash with CS-1262's options A, B and C.

- **Pool A. Several arrays behind a `switch`.** K arrays of one class are bound at fixed bindings (K a constant in the shader). `imageryTexture` switches on the reference's array and samples that one. WGSL refuses `textureSample` (implicit derivatives) in control flow it can't prove uniform, and a value read from a record isn't provably uniform. There are two ways around that:
  - _Explicit gradients_ (`textureSampleGrad`, derivatives taken once before the switch), which WGSL allows anywhere. The imagery cross-fade already does this. Measured, it is the expensive way.
  - _Implicit derivatives, with the uniformity check off on the imagery function only._ The WGSL rule: a derivative, or `textureSample`, called in non-uniform control flow returns an indeterminate value (WGSL 15.6.2, "Derivatives", and 17.7.8, `textureSample`). That isn't undefined behavior, but the value can be anything. So correctness rests on every 2 × 2 quad taking one branch. That holds here because the reference is per draw record: the fragment stage reads `r.imagerySlice` from the draw's record (`surface.slang`, where it samples imagery and cross-fades it), and helper invocations belong to the same primitive, so a quad never spans two draws.
- **Where the check goes off: one function, not the module.** The surface module is one WGSL unit linked with a custom shader's generated stages (`cesiumVertexStage` and `cesiumFragmentStage`, listed in `surface.slang`'s header), and the linker allows directives only in the first unit (`shaders/link/linker.ts`). So a module-wide `diagnostic(off, derivative_uniformity)` would also cover a custom shader author's `cesiumFragmentStage`. Today a custom shader that calls `textureSample` or `dpdx` in non-uniform control flow fails to compile. With the directive, it would compile and return indeterminate values. Instead, `imageryTexture` goes in a hand-written WGSL unit, with `@diagnostic(off, derivative_uniformity)` on its function declaration. There is precedent: `surfaceVertex.wgsl` and the moments' bindings unit are hand-written WGSL linked beside the Slang output. The check stays on for the rest of the surface module and for custom shaders. Whether Slang could emit a function-scoped WGSL diagnostic itself wasn't checked; hand-written WGSL puts it exactly where it's meant to be.
- **What was verified, and how** (2026-12-05):
  - _The specification_ (WGSL, W3C Candidate Recommendation Draft of 28 November 2026, read 2026-12-05). A `@diagnostic` attribute at the start of a function declaration is a range diagnostic filter whose affected range is that declaration (2.3.3). In the uniformity rules for function calls (15.2.7), a call to `textureSample` or a derivative whose nearest enclosing filter for `derivative_uniformity` is `off` gets the call-site tag `CallSiteNoRestriction`. So it adds no uniformity requirement to the function that contains it, and that function's callers aren't required to call it in uniform control flow: the requirement doesn't spread.
  - _Chrome's compiler_ (Tint, in Chrome 156 through Playwright, under the gpu lock), on six small modules. A two-array switch over `textureSample` with no filter is refused ("'textureSample' must only be called from uniform control flow"). With the module-wide directive, or with the attribute on the function only, it compiles. With the attribute, a caller that calls the function inside a non-uniform `if` compiles too. With the attribute in place, another function's `textureSample` in non-uniform control flow is still refused, and so is a `dpdx` in the caller's non-uniform branch. The spike's switch variants now carry the attribute on their fetch function, not the module, and they compile (section 6).
  - _naga_ (naga-wasm 30.2.0) parses the attribute, but it accepted all six modules, the refused ones included, so it is no evidence either way.
  - _The engine's linker_ reads an attributed function as a function, not a directive (`shaders/link/declarations.ts`), so the unit can sit anywhere in the link.
- **Pool B. An atlas array.** Larger layers, each holding many slices: a 2,048-texel layer holds 8 × 8 slices of 256 texels. One binding, no branch, so `textureSample` stays in uniform control flow and needs no filter. 2,048 such layers hold 131,072 slices, far past any budget. The cost is at the slices' edges. Neighbors in a layer are unrelated imagery, and the filter must never reach them:
  - Clamping half a texel inside the cell works at level 0. At a coarser level, the inset has to be half a texel of that level, which the shader can work out from the derivatives.
  - **The imagery sampler is 16× anisotropic** (`world.imagery`). At grazing angles, the footprint runs many texels along the major axis, past any clamp of the center. That is the steep, low views this pool exists for. Gutters wide enough for it waste most of a cell, and lower anisotropy blurs those views. Hardware clamps each array layer on its own, so Pool A doesn't have this problem.
  - CS-1262's C (several tiles in one slice) overlaps Pool B: both pack more than one tile's imagery into one layer.
- **Sampling every array and keeping one** (the naive form of Pool A). It stays in uniform control flow with no filter, but it pays K samples for one. Measured, it is about 4 to 5 times today's cost at 4 arrays on 64-pixel tiles. Not a candidate.

**The binding budget.** The opaque fragment stage binds 13 sampled textures of the `base` tier's 16, and the translucent one binds 14:

- group 0: the specular and irradiance cubes, the BRDF table, the sun's light table, the aerial-perspective volume and grid, and the shadow cascades (7);
- group 1: the imagery array (1);
- group 2: the material texture set (5).

Custom shaders get what's left: 2 textures, since a custom shader's textures must also fit the translucent layout. Each array past the first costs one more in both layouts. So Pool A at K = 2 leaves custom shaders 1, K = 3 leaves them none, and K = 4 breaks `base`. Section 8 asks where a second binding should come from. One way keeps custom shaders' room by merging two group-0 tables, both `rgba16float`: the BRDF table (64 × 64) and the sun's light table (256 × 64) go in one 2-layer `texture_2d_array` of 256 × 64, one table a layer. Packing them side by side in one layer would bleed half a texel between them. The BRDF fills 64 of its layer's 256 columns, so its lookup scales u by a quarter and clamps half a texel inside them, and its compute pass writes a storage view of that layer. Pool B costs no binding.

A binding count is code, not data: the "No shader variants for binding counts" rule in [gpu-limits-and-capacities.md](gpu-limits-and-capacities.md) holds. K is fixed for every device. A device with fewer layers per array gets fewer slices, and past them the fallback in section 5 applies.

## 4. Memory inside the host's budget

The pool lives inside the one host-owned budget (CS-321, CS-322). The host sets the bytes, the engine never resizes them, and at the budget the engine stops refining and says so (`view.support`).

**Bytes per slice by class** (`rgba8unorm` is 4 bytes a texel; a full mip chain adds a third; BC7 and ASTC 4 × 4 are 1 byte a texel, a quarter of `rgba8unorm`):

| Class                             | Base level | With mips |
| --------------------------------- | ---------: | --------: |
| 64 × 64, `rgba8unorm`             |     16 KiB |  21.3 KiB |
| 128 × 128, `rgba8unorm`           |     64 KiB |  85.3 KiB |
| 256 × 256, `rgba8unorm` (imagery) |    256 KiB |   341 KiB |
| 512 × 512, `rgba8unorm`           |      1 MiB |  1.33 MiB |
| 1024 × 1024, `rgba8unorm`         |      4 MiB |  5.33 MiB |
| 1024 × 1024, BC7 or ASTC 4 × 4    |      1 MiB |  1.33 MiB |
| 2048 × 2048, `rgba8unorm`         |     16 MiB |  21.3 MiB |

- **Charged by the array.** An array is allocated whole and charged whole, so the budget sees a few large blocks rather than thousands of slices. The last array grows by copy as `SlicePool` grows today (at 90% of its need, one copy in flight, inside an out-of-memory error scope). An array past the first opens only when the budget grants its bytes. CS-441 puts imagery slices in the byte budget, and the pool's arrays are what it counts.
- **A growth's copy is charged too.** Growing an array by copy holds both copies until the copy is done: growing a 1,024-layer array to 2,048 holds about 341 MiB and 683 MiB at once. The pool asks the budget for the new array's bytes while the old array's are still charged, so the budget sees the peak, and a refusal is handled like any other. Near the budget, when the copy won't fit but the new array's size alone would, the pool opens the next array (if one of the K is free) instead of growing the last one, and pays no copy.
- **A single resource's size.** Some platforms limit how large one texture may be, below what the device's layer limit allows. A 2,048-layer imagery array with mips is about 683 MiB. **Can't tell** which platforms limit it or where. Allocation runs inside an out-of-memory error scope, as `SlicePool`'s growth does, so a refusal stops that array's growth there, as it does today.
- **Past the budget, the ancestor gives** (CS-1262's B). A tile that can't get a slice draws its nearest ancestor's slice that is resident, up to 8 levels up (`MAX_IMAGERY_LEVELS_UP`). `packImagery` and `imageryUv` already draw a tile from an ancestor's slice until its own is composited, so no new shader path is needed. Terrain stays exact, and imagery is coarser where the budget runs out. At ×10 at the default budget, about a quarter of the slices fit. The rest draw from one or two levels up, since each level up covers four tiles.
- **Smaller slices for small tiles**, a 64-texel class for tiles a few dozen pixels on screen, would be another lever. It isn't recommended: an ancestor's slice gives the same texel density to every tile it covers and is shared, so B uses less memory for the same image.

## 5. Eviction and residency without churn

The slices are a cache. Today, past the ceiling, layers recycle slices they need again, and imagery thrashes: the requests that CS-1263 counts. The pool keeps the same rules (most recently used first, per-layer shares in proportion to need) and adds priorities and refusals:

- **Three priorities:** a slice drawn this tick, then one a waiting tile needs, then a cached one no tile draws. A slice drawn this tick is never evicted for a waiting tile. When every slice is drawn and the pool can't grow, the waiting tile isn't given one. It draws its ancestor's and is marked as waiting for room. It asks again only when a slice frees, not every tick. (Stopping the repeated requests is CS-1263's fix, needed either way.)
- **A tile that loses its slice** has its record's imagery reference switched to its nearest resident ancestor's, with today's cross-fade (`imageryFrom`, `imageryFade`), so it doesn't pop. With no ancestor resident within 8 levels, it draws the base color, as a tile with nothing composited does today.
- **Hysteresis**, as `SlicePool`'s: grow at 90% of need, and shrink only when the need has stayed under 50% of the next size down for 600 updates. A new array opens at 90% of the pool's capacity if the budget grants it. The emptiest array closes when the need fits in the others with the same margin, held for the same 600 updates. Its live slices move into free layers elsewhere, in one copy, and their users renumber (`SliceUser.relocate`).
- **Refusals back off.** A slice granted this tick isn't evicted in the same tick. A refusal from the budget is retried after a cool-down, as growth is after an out-of-memory error (`SLICE_GROWTH_RETRY_AFTER`), not every tick.
- **References stay direct** (array and layer in the record), not looked up through a table. A table would make moves cheaper. But it costs a storage-buffer read per sample and a storage binding, and the translucent fragment stage already uses all 8 of `base`'s. Moves are rare (shrinking only), so renumbering records is cheaper overall.

## 6. Measured: cost per sample

The Lab spike `spikes/texturePool.ts` (`dyno lab texturePool`) draws a 2560 × 1440 pass cut into screen tiles. Each tile samples a 256-texel slice with its mips four times, with references hashed so neighboring tiles hold unrelated slices, as an LRU leaves them. The tiles are 64 pixels (a near view) or 16 pixels (a steep warp's distant tiles). The data is synthetic noise, and the sampler trilinear without anisotropy.

**How it times.** GPU timestamps, unquantized in the Lab's browser, at the start of the first pass and the end of the last of 8 passes in one command buffer. Each variant and tile size takes 3 warm-up rounds, then 12 timed rounds, and the median round, per pass. A pass that reads the reference and samples nothing is timed the same way, and its time (the pass's fixed cost) is taken off every variant's. The variants ran one after another, not interleaved. The machine wasn't quiet: its load stood at 24 to 40 on 8 cores, since `dyno lab` takes only the gpu lock.

**Runs**, on an Apple M2 under Edge: `2026-12-05T20-43-23-877Z-apple-metal-3` and `2026-12-05T20-43-49-007Z-apple-metal-3` (all variants), and `2026-12-05T20-41-40-100Z-apple-metal-3`, an earlier run of the explicit-gradient variants and the all-arrays variant only. The ranges below include all three. The two full runs agree within about 10% on 64-pixel tiles. On 16-pixel tiles, where the time above the pass's fixed cost is a few tenths of a millisecond, they differ by up to about 36% (the atlas with `textureSample`: 2.2 against 3.0). With the earlier run, the atlas with explicit gradients spreads by about 20% at 64 pixels (1.48 to 1.78) and 36% at 16 (10.0 to 13.7).

Each variant's time above the pass's fixed cost, as a multiple of today's one array with `textureSample`:

| Variant                                       | 64-pixel tiles | 16-pixel tiles |
| --------------------------------------------- | -------------: | -------------: |
| One array, `textureSample` (today)            |              1 |              1 |
| One array, `textureSampleGrad`                |      1.26–1.41 |        6.2–7.8 |
| Pool A: 2 arrays, switch, `textureSampleGrad` |      1.25–1.37 |        6.2–7.7 |
| Pool A: 2 arrays, switch, `textureSample`     |      1.01–1.08 |        3.3–3.4 |
| Pool A: 4 arrays, switch, `textureSample`     |      1.08–1.10 |        5.5–6.5 |
| Pool B: atlas, `textureSampleGrad`            |      1.48–1.78 |      10.0–13.7 |
| Pool B: atlas, `textureSample`                |      0.93–0.94 |        2.2–3.0 |
| 4 arrays, all sampled                         |        4.3–5.0 |          22–27 |

What it says:

- **The switch costs little; explicit gradients cost a lot.** A two-way switch over `textureSampleGrad` costs the same as `textureSampleGrad` with no switch. But on this GPU, explicit gradients cost about 1.3 to 1.4 times implicit ones at 64-pixel tiles and about 6 to 8 times at 16-pixel tiles. That is the steep warp the pool exists for. So Pool A only makes sense with `textureSample` and the uniformity check off on its function.
- **Pool A with `textureSample` costs about what today costs on near tiles.** On 16-pixel tiles it costs about 3.4 times today's, net of the pass's fixed cost. That is still less absolute time than on 64-pixel tiles, because today's cost there is small (cache-resident coarse mips). Gross, the 16-pixel pass takes under twice as long as today's (1.8 to 1.9 times). Net, the 16-pixel pass's sampling takes under half a millisecond at 2560 × 1440 for four samples a pixel. Four arrays cost more than two.
- **The atlas with `textureSample` is the cheapest pooled option** at both tile sizes. But this spike's sampler isn't anisotropic, and its clamp is level 0's only. The atlas's real problem, bleeding at grazing angles under 16× anisotropy, isn't measured here. **Can't tell** how the atlas looks without the globe and imagery parity suites on an implementation.
- **Can't tell from this spike:**
  - Other GPUs and browsers. Only one GPU and one browser ran. Before a choice is built, the spike should run on a Windows GPU: a D3D compiler may flatten the switch so that every array is sampled and one kept, which costs what the all-arrays row costs. Can't confirm that from here.
  - A steep warp's real reuse. The spike draws 576 distinct slices, where a steep warp draws thousands, so its texture cache is kinder than a real scene's.
  - Anisotropy. The footprints are screen-aligned and isotropic, so Pool A's cost under 16× anisotropy isn't measured.
  - Mixed arrays within a pixel. All 4 samples come from one slice, in one array. Real imagery and night lights may sit in different arrays, so a pixel may read two arrays, which the spike doesn't time.

## 7. Materials, bindless and WebGL 2

**Material textures.** The r50 decision stands: texture arrays for materials wait for a measured need, such as a translucent custom shader past 16 textures, or until bindless ships. Material textures come in any size, with repeat wrap modes and their own samplers. Fitting them to classes would resample them, and an atlas can't repeat. When a need comes, materials join as array classes (by size, format and wrap) behind Pool A's switch inside `materialTexture`. Pool B serves only clamped, fixed-size content like imagery slices.

**A middle step: sized binding arrays.** WebGPU's draft `sized-binding-arrays` proposal ([risks.md](risks.md), "Bindless textures") would bind a fixed-size array of textures at one binding and let the shader index it. Pool A's switch would become an index into K textures, with no caller change. Its elements still count toward `maxSampledTexturesPerShaderStage`, so it doesn't free a binding: K stays where section 3's budget puts it. Whether it allows a non-uniform index with implicit derivatives wasn't checked: **can't tell**. It sits between the switch and bindless.

**Bindless, with no caller change.** WebGPU's resource tables are a draft (the `bindless` proposal, created 13 October 2025, read 2026-11-08). They have a table of up to 65,536 entries read by index. When they ship:

- the allocator gives each array (or each slice, as a texture of its own) a table index, and a reference becomes that index;
- `imageryTexture` and `materialTexture` become a table read and a sample, the switch goes, and K stops being a limit;
- group 1's imagery binding and group 2's texture sets become one table for the world.

Callers, the record's layout, `GlobeImagery` and material sharing don't change. A per-slice texture in a table also removes Pool B's edge problem, so an atlas built now would be the part that bindless throws away. Whether the draft allows a non-uniform index with implicit derivatives is still open: **can't tell** from the draft. Pool A's function-scoped filter or explicit gradients cover either answer.

**WebGL 2, on its own limits.** WebGL 2's floor is `MAX_ARRAY_TEXTURE_LAYERS` ≥ 256 (95% of Android reports at 512 or more; Windows, macOS, iOS and ChromeOS at 2,048 or more), `MAX_TEXTURE_SIZE` ≥ 4,096, and 16 fragment texture units. The same interface holds: a reference in the record, and one GLSL function. GLSL ES 3.00 lets a sampler array be indexed only by a constant. So Pool A is a `switch` whose cases name one sampler each, which is allowed. As in WGSL, implicit derivatives inside it are meaningful only while the quad agrees, which it does per draw. With Pool A at K = 2, WebGL 2 holds 512 slices on a 256-layer device and 4,095 on a desktop. Pool B would hold 16,384 at 256 layers. That is a reason for the atlas on low-end mobile, if its edges pass. WebGL 2 draws no globe imagery yet (`webgl2/device.ts` refuses it), so this is a constraint on the design, not near-term work.

## 8. Options and recommendation

Two decisions for the owner, plus CS-1262, which this design feeds. Each goes back as a decision item. This note settles none of them. Q1's options are called Pool A, B and C, so they don't clash with CS-1262's A, B and C.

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

**CS-1262 (what gives past the ceiling)**, with this design: the layer ceiling stops being what binds once the pool holds two arrays. Past the byte budget, CS-1262's B (an ancestor's imagery, with no churn). CS-1262's C (several tiles in one slice) overlaps Pool B. **Recommendation:** CS-1262's B, past the budget rather than past one array's layers. Its A only if the image at the budget calls for it.

**What doesn't need the owner** (cheap to change, decided in the implementation): the record's reference format, the eviction priorities and hysteresis constants, whether a growth near the budget copies or opens the next array, and when materials join (the r50 rule: on a measured need).
