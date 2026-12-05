# The shader route: Slang → WGSL → naga → GLSL ES 3.00 at build time (CS-32)

A decision tool for the WebGL 2 renderer (`docs/superpowers/plans/2026-11-13-webgl2-renderer.md`, section 4 and CS-32's row; `docs/design/wgsl-input.md`, section 5.2). It asks whether the engine's own WebGL 2 entry points can be written once in Slang and reach GLSL ES 3.00 at build time through WGSL and a pinned naga built natively, and whether our own naga build stays small next to the published naga-wasm.

**Scope.** This route is for 2.0's own WebGL 2 entry points only: GLSL written at build time and checked in. It is not a way for shader code from cesium-runtime to reach another viewer: no generated shader code goes through the runtime to any renderer (CS-1778), and the runtime's output stays renderer-agnostic (CS-1793, not decided here). Hook functions translated at run time by a stub entry point are a separate spike (F1 in `docs/design/wgsl-input.md`, section 13).

Nothing here ships: the translator, the Slang surface, the probes and the page are throwaway, and nothing in `packages/` imports them. The translator is a Cargo workspace of its own, outside cesium-runtime's (naga is already pinned there, `=30.0.2` with `wgsl-in` and `glsl-out`, by CS-1435). Nothing built is in the repository: the Cargo target and the WebAssembly build stay in the spike's store, `~/.cesium-bench/shader-route-spike` (or `SHADER_ROUTE_SPIKE_DIR`).

## Run it

```sh
node spikes/shader-route/build.mjs --naga    # the native translator, into the store (cargo, --locked, --offline; on a fresh machine run `cargo fetch --locked` first, which downloads the 31 checksummed crates from crates.io)
node spikes/shader-route/build.mjs           # Slang → WGSL → naga → generated/ (slangc: SLANGC or `npm run setup`'s)
node spikes/shader-route/build.mjs --check   # fails if generated/ is out of date
node spikes/shader-route/build.mjs --wasm    # the same translator for wasm32-unknown-unknown (the size record)
node spikes/shader-route/compare.mjs         # the A/B with naga-wasm (the root devDependency, CS-835), the WebAssembly build's output, sizes

# Both APIs drawn and compared, and each program's compile cost, through Dyno:
npx @cesium/dyno measure start lab shaderRoute --caller <you>
```

Opened by hand on a dev server, `/spikes/shader-route/shaderRoute.html` has a Run button. The translator is found through `NAGA`, as `slangc` is through `SLANGC`.

## Settings

- **Toolchain.** slangc 2026.22 (the engine's pin); naga 30.0.2 with the `wgsl-in` and `glsl-out` features only, every crate pinned by `naga-route/Cargo.lock`; rustc and cargo 1.100.0; release profile `opt-level = "z"`, fat LTO, one codegen unit, `panic = "abort"`, stripped. No `wasm-opt` or `wasm-bindgen` (neither is installed): the module is a plain C interface. The published naga-wasm 30.2.0 is the root devDependency (`package.json`, CS-835); nothing new was downloaded.
- **naga's GLSL options.** `Version::Embedded { version: 300, is_webgl: true }`; `Restrict` set for indices and buffers, which naga's GLSL writer ignores, and `Unchecked` for image loads (finding 2); writer flags empty for a renderer with `EXT_clip_control` (upper left, zero to one), and `ADJUST_COORDINATE_SPACE` for one without; validation with every flag and none of naga's optional capabilities.
- **The entry points,** per the plan's row: a minimal surface (`slang/surface.slang`: vertex attributes, one uniform block, an RGBA32UI data texture read by feature ID, a base color texture and its sampler); the engine's own `present` pass (`packages/core/src/shaders/present.slang`, `vs` and `fs`, unchanged); and one atmosphere table as a fragment pass, the engine's own sky-view table (`packages/core/src/atmosphere/sky.slang`, `skyVertex` and `skyViewFragment`, unchanged).
- **The probes,** for the naga issues `docs/design/wgsl-input.md` section 5.2 names and the plan's list (uniform layouts against std140, texture and sampler pairs, integer textures, `invariant`): an integer-vector `select`, `pack4x8unorm`, `@invariant` (in WGSL by hand, since Slang can't write it) and a `mat3x2` in a uniform block (in WGSL by hand, as a page's hook may be).
- **The page.** Each case is drawn on WebGPU from the per-entry WGSL and on WebGL 2 from naga's GLSL, into 64 × 64 (192 × 112 for the sky-view table) RGBA32F targets with the same uniforms, textures and vertices, then compared value by value. The GLSL is bound only from naga's reflection in the manifests, as a renderer would: uniform blocks by naga's block name at points numbered from 0 per draw (one per WGSL group and binding the program uses), combined samplers by name with the WGSL sampler's state as a sampler object, attributes at naga's `layout(location = n)`. Tolerances: 1/255 absolute for display-referred outputs (the surface, present), 10⁻⁴ relative for the sky-view table (radiance, linear light, in the units of the atmosphere's output), 10⁻⁶ for the probes. These are stricter than the plan's image tolerances (FLIP), since both sides run the same source on the same GPU, although through different compilers (Tint and ANGLE). WebGPU is drawn twice and compared with itself first, as section 7 of the plan asks. Costs: 15 repetitions per program of WebGL 2 compile and link against WebGPU's two modules and pipeline, each with a unique comment so no cache keyed on the source text answers.

## Findings

1. **The route compiles, links and draws with no change to the engine's Slang.** Slang 2026.22's WGSL for all three entry points goes through naga 30.0.2's reader, validator and GLSL ES 3.00 writer with no error and no edit, `present` and the sky-view table straight from the engine's sources. On WebGL 2 all three compile, link and draw; the surface and `present` match WebGPU, and the sky-view table misses its preset tolerance (largest absolute difference 3.1 × 10⁻⁹ in radiance units; Results, below).
2. **naga's GLSL writer applies only the image-load policy, and ES 3.00 can't use it.** In naga 30.0.2 the GLSL back end reads `policies.image_load` alone (`back/glsl/writer.rs`; `features.rs` asks for `TEXTURE_LEVELS` whenever it isn't `Unchecked`). The index, buffer and binding-array policies do nothing on this route. A `Restrict` or `ReadZeroSkipWrite` image-load policy clamps a `texelFetch`'s level with `textureQueryLevels`, which GLSL ES 3.00 lacks, so every `textureLoad` with a level fails to write ("doesn't support Features(TEXTURE_LEVELS)"). The route sets every policy `Unchecked`. What bounds an out-of-range access on WebGL 2 is the API's own rules: the WebGL 2 specification's "Texel Fetches" section (an out-of-range fetch returns zero, or (0, 0, 0, 1) from an incomplete texture) and its "Out-of-Range Array Accesses" rule. The engine's shaders don't clamp every image-load coordinate: `present`'s fragment shader loads at `int2(frag.xy - params.origin)` with no clamp, and the sky's weights index isn't clamped either. So on WebGL 2 a bad coordinate reads zero or an undefined in-bounds value, where on WebGPU it follows WGSL's clamping, and a parity check can't tell the two apart for that case.
3. **Compile one entry point per slangc call.** Compiled together, each stage's WGSL carries the other's functions, and naga writes every function that reads no global the entry point leaves out. The fullscreen vertex shaders carried the whole fragment shader: `present`'s was 5,340 bytes of GLSL, 423 compiled alone; the sky's 4,852, 651 alone. The build compiles each entry point on its own; stages still match, by naga's location-based varying names (`_vs2fs_location0`).
4. **Uniform layouts match std140, because Slang never writes a bare matrix into a block.** Slang lays out every uniform struct for std140 (`Frame_std140_0`, explicit `@align`) and stores each matrix as `array<vec4<f32>, N>` (`_MatrixStorage_float3x2_ColMajorstd140`), rebuilding the matrix at each use. So naga's open issue with `matCx2` in a uniform block (the WGSL stride is 8 bytes, std140's 16) never arises on this route. It does for WGSL written by hand: the `matCx2` probe's GLSL declares `mat3x2` in a std140 block, which reads other bytes than WebGPU does (Lab results below). That matters for F1's hooks, not for the engine's entry points. The cost is code size: a matrix's every use reads its sixteen components (the surface's vertex shader is 5,463 bytes).
5. **Textures and samplers combine as the design note expects.** Each (texture, sampler) pair the entry point uses becomes one `sampler2D` (or `sampler3D`) named from the texture's binding (`_group_1_binding_1_fs`), and naga's reflection maps it back to both WGSL globals. One sampler shared by two textures (the sky's `tableSampler`) gives two combined samplers. A texture read only by `textureLoad` has no sampler. Integer textures become `highp usampler2D` read with `texelFetch`. Each stage names its uniform block on its own (`Frame_std140_0_block_0Vertex`, `…_block_0Fragment`), so a renderer binds both to the same point.
6. **`invariant`: naga keeps it, Slang can't write it.** WGSL's `@invariant` becomes `invariant gl_Position;`. Slang 2026.22 writes no `@invariant` for WGSL (tried with `precise`). A depth prepass with an equal depth test across programs needs it, so the build would add it after slangc, by entry point.
7. **The three naga issues from section 5.2.** The integer-vector `select` comes out as `mix(ivec2, ivec2, bvec2)`, which GLSL ES 3.00 lacks: naga writes it without complaint, so only a GLSL compile catches it (Lab results below). Slang writes such a `select` for `select(bool2, int2, int2)`. `pack4x8unorm` and `unpack4x8unorm` are refused by naga at build time ("unsupported external: packUnorm4x8"), which is the safe failure. `matCx2` is finding 4.
8. **The coordinate conventions.** With `EXT_clip_control` set to upper left and zero to one, naga's GLSL needs no change: window coordinates, `gl_FragCoord` and texture rows read as WebGPU's do. Without it, `ADJUST_COORDINATE_SPACE` adds one line to each vertex shader (`gl_Position.yz = vec2(-gl_Position.y, gl_Position.z * 2.0 - gl_Position.w)`) and changes no fragment shader. The Lab results say which front-face setting matches WebGPU's in each case. Depth isn't compared here; the depth paths are CS-36's.
9. **naga 30.0.1 and 30.0.2 write the same text.** The published naga-wasm (30.2.0, which wraps naga 30.0.1) and our native build, both without bounds checks (naga-wasm exposes no policies), write identical GLSL for all 14 entry points, and both refuse `pack4x8unorm`. Our WebAssembly build writes the same as our native build on all 28 outputs (both coordinate settings).

## Sizes

The size record against the published naga-wasm (`compare.mjs`; the root devDependency, `package.json`, CS-835; nothing new was downloaded; brotli at quality 11):

| Build                                                              | Raw bytes | Brotli  |
| ------------------------------------------------------------------ | --------- | ------- |
| naga-wasm 30.2.0 (naga 30.0.1; every reader and writer)            | 2,053,200 | 592,380 |
| Ours for wasm32 (naga 30.0.2; WGSL reader, validator, GLSL writer) | 1,061,684 | 284,794 |
| Ours, native (aarch64-apple-darwin), the build-time command        | 1,017,840 | n/a     |

Ours is about half of naga-wasm, raw and compressed, without `wasm-opt`. The two don't carry the same features: naga-wasm has every front end and back end. The plan's rule ("ours is chosen unless it's far larger") is met. Its first load is CS-57's measurement, not this spike's.

The generated code, per route (both stages; the clip-control variant):

| Route    | WGSL bytes (brotli) | GLSL bytes (brotli) |
| -------- | ------------------- | ------------------- |
| surface  | 6,883 (1,235)       | 8,966 (1,605)       |
| present  | 9,884 (2,832)       | 11,209 (2,827)      |
| sky-view | 18,739 (4,078)      | 28,888 (5,723)      |

The GLSL is 1.0 to 1.5 times the WGSL compressed. The engine's checked-in GLSL would ship in the WebGL 2 renderer's own chunk, which loads only on a WebGL 2 view.

## Results (Dyno)

Two Lab runs on Apple Metal (ANGLE's Metal renderer for WebGL 2, `EXT_clip_control` present). The first, `2026-12-05T09-31-06-002Z-apple-metal-3`, failed the sky-view case on a page bug: it bound uniform blocks at group × 16 + binding, past the 24 binding points WebGL 2 guarantees. The page now numbers each draw's blocks from 0. The page's verdict logic changed between the two runs: the front-face pairings that differ now count as expected (the tolerances were committed before the reported run). The second, `2026-12-05T11-48-18-212Z-apple-metal-3`, is the one below. It ran with Dyno's GPU bar loosened to 45 percent, because the system's animated wallpaper held the GPU at about 38 percent for more than two hours, so its costs read as from a busy machine.

- **WebGPU against itself:** identical in every case (largest difference 0).
- **The surface:** matches WebGPU (largest difference 1.2 × 10⁻⁷ on a display value from 0 to 1) with clip control and counterclockwise front faces, and without clip control (`ADJUST_COORDINATE_SPACE`) with clockwise front faces. The other two pairings differ, as expected: the flip in the adjusted vertex shader reverses the winding.
- **`present`:** matches in all three settings (AgX with sRGB for the eye, PBR Neutral with gamma 2.2 and ACES unencoded for a camera), in both coordinate variants (largest difference 1.4 × 10⁻⁷ on a display value from 0 to 1).
- **The sky-view table:** compiles, links and draws in both instances (groups 0 and 1) and both variants. It misses the tolerance set before the run, 10⁻⁴ relative with no absolute floor: 3,456 of 86,016 values are over it, the largest 6.9 × 10⁻⁴ relative. The largest absolute difference is 3.1 × 10⁻⁹ in those radiance units (3.7 × 10⁻⁹ in group 1), and the first value over is a radiance (the table's linear-light output, in the engine's atmosphere units) of about 6 × 10⁻⁶ that differs by 2 × 10⁻⁹. Both variants give the same numbers, so the coordinate handling isn't the cause, and WebGPU is identical with itself. The likely cause is the two compilers to Metal (Tint for WGSL, ANGLE for GLSL) ordering the table's float sums and transcendentals differently, which shows most in relative terms on values near zero. That isn't shown here: comparing the two Metal outputs would. The tolerance had no absolute floor, which a linear-light table with values near zero needs; CS-36's parity checks should state one.
- **The probes:** the integer-vector `select` fails to compile in WebGL 2, as finding 7 predicts. `invariant` compiles and matches. `matCx2` written by hand reads other bytes than WebGPU (largest difference 7), as finding 4 predicts.
- **Costs:** a WebGL 2 program's compile and link took about twice as long as WebGPU's two modules and pipeline, for each route (median of 15, each with a unique comment): about 2.1 times for the surface, 2.0 for `present` and 2.4 for the sky-view table. One run, on one GPU, on a busy machine as above, so read them as a rough ratio. The ratio moved between the two runs, both near 2 times. The values are in the run's record.

## What it asks

Under the report's `questions` and `calls`; in short:

- **The route is confirmed** for CS-36's entry points, with the settings above, and our crate is adopted, since it is about half of naga-wasm (the plan's rule). naga itself is not a new dependency: CS-1435 already pins `=30.0.2` with `wgsl-in` and `glsl-out` in cesium-runtime, and every crate in the spike's lock is already in cesium-runtime's lock. The engine's build would: compile each entry point on its own, translate with the pinned native naga found through `NAGA`, check the GLSL in as generated code with a `--check` mode, and compile each program in a GLSL ES 3.00 validator or in CI's browser, since naga can write GLSL that doesn't compile (finding 7).
- **A renderer binds uniform blocks at compact points** per program, not at a point per WGSL group and binding, since WebGL 2 guarantees only 24.
- **Parity tolerances for route-built tables** need an absolute floor beside the relative one (the sky-view result).
- **naga's pin** (CS-57): 30.0.2 writes the integer-vector `select` that ES 3.00 can't compile. Trunk has a fix; the commit isn't named here and the registry's 30.0.2 sources and changelog don't show it, so it is unverified which release will carry it. Three options: (a) pin a naga with the fix when a release has it; (b) have the build refuse an integer-vector `select` by name; (c) compile every generated program in a GLSL ES 3.00 validator or in CI's browser. (b) covers only build time: CS-57's pin also serves the lazily loaded run-time shader module, so refusing by name at build time doesn't cover run-time hooks. naga's GLSL writer also ignores the index, buffer and binding-array policies, so no pin changes bounds behavior on this route (finding 2). The recommendation is (c) plus (b) now, and (a) when a release carries the fix.
- **Not decided here, filed as follow-up:** the engine's build-time GLSL route. It relates to CS-36, which needs CS-32 and builds the WebGL 2 entry points: it is CS-36's build step, not a separate item. The tolerance floor above folds into CS-36's parity checks.

## Files

| File                      | What                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `naga-route/`             | The translator: naga 30.0.2, a native command (`naga-route`) and the same code as a plain C interface for wasm32.               |
| `slang/surface.slang`     | The minimal surface entry point.                                                                                                |
| `slang/probes/`           | The four probes.                                                                                                                |
| `build.mjs`               | The route: slangc per entry point, then the translator twice (with and without `ADJUST_COORDINATE_SPACE`), into generated/.     |
| `generated/`              | The route's output, checked in as the engine's would be: per-entry WGSL, GLSL, and a manifest per route with naga's reflection. |
| `compare.mjs`             | The A/B with naga-wasm, our WebAssembly build's output, and the sizes.                                                          |
| `shaderRoute.ts`, `.html` | The Lab page (`dyno lab shaderRoute`).                                                                                          |
| `store.mjs`               | Where the store is, and where the translator is found.                                                                          |
