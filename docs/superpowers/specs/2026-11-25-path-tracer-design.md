# A path tracer behind the renderer seam (design, 2026-11-25)

**Status:** proposed. The owner's choices from a design conversation on 2026-11-25 are marked "(owner)". The rest are the chief of staff's proposals, marked "(proposal)", for the builder to confirm or change with a reason.

> **Superseded in part, deferred to CS-1426 (2026-11-29, [wgsl-input.md](../../design/wgsl-input.md), section 9):** "every per-hit decision is a user program in Cesium IR" and "user code reaches the engine only as Cesium IR" no longer hold. Programs are WGSL functions linked by name against declared boundaries; CS-1426 amends this design when it plans.

## Intent

A path tracer is a second renderer beside the rasterizer, on the same seam: `RenderDevice`, in `packages/core/src/scene/renderSeam.ts`. It serves the engine's users with physically based images (owner).

- **Real-time first** (owner). Offline rendering is a separate, engine-wide path (see "Not in this design").
- **General, as OptiX is** (owner). The engine supplies mechanisms, and the application chooses the trade-offs. "Real-time" is configuration, not one target, because the engine can't know a user's intent ahead of time (owner).
- **Physically accurate** (owner): unbiased where depth is limited, emissive surfaces, the content types that make sense in a path tracer, and denoising through the post-processing pipeline.

It builds on the owner's earlier sketch: `docs/design/sky-light-and-points-unifications.md`, "Path tracing as a pluggable renderer" (2026-11-08). Its points still hold:

- a renderer takes a scene and a view and gives linear HDR light, with depth, IDs and whatever stages read;
- the observer turns that into pixels for either renderer, so exposure and glare match;
- materials, the media stack, the light list and placements are renderer-neutral;
- one view can trace beside one that rasterizes.

## Goals

1. **A wavefront path tracer as the core,** with a hybrid configuration where the rasterizer supplies primary visibility (owner). Same programs, same accumulation, same denoiser.
2. **OptiX's division of labor** (owner, learning from OptiX's design). The engine owns acceleration structures, traversal, scheduling, accumulation and denoising, and never knows what a ray carries. Every per-hit decision is a user program in Cesium IR.
3. **Agnostic to the color model** (owner, "the same way that optix does"). The payload is the program's type: an RGB triple, or a spectral sample (for example a hero wavelength with three companions). The film converts the payload to linear HDR for the observer.
4. **Unbiased estimation where it matters** (owner): Russian roulette instead of a hard depth cap, light sampling with multiple importance sampling for emissive surfaces, and a reference mode whose result converges without bias.
5. **Configurable real-time** (owner). The proposal for what's configurable:
   - samples per pixel and per frame, accumulation across frames, resolution scale;
   - how paths terminate (Russian roulette thresholds, an optional maximum depth reported as bias);
   - light-sampling strategy (multiple importance sampling, or reservoir resampling such as ReSTIR, whose bias is stated);
   - the denoiser and its inputs, and BVH build quality.

   Named presets (interactive, reference) are settings bundles, not modes in the code (proposal).
6. **Denoising through the post pipeline** (owner). The tracer hands the denoiser linear HDR plus render products: albedo, normal, depth, motion and variance (CS-813). Denoising runs before exposure, through the custom post-processing interface (`docs/design/custom-post-processing.md`) (proposal).
7. **Content that makes sense in a path tracer** (owner). The proposal:
   - triangle meshes (3D Tiles, glTF, models), terrain, with imagery as textures;
   - exact B-reps, intersected analytically, where a tracer beats a rasterizer;
   - point clouds as oriented discs, and Gaussian splats traced directly;
   - the atmosphere and media as participating media, with the sky model's physics;
   - vectors, drapes and labels, as below.

## Drapes, decals, vectors and labels (owner: "draping might impact how vectors and labels are evaluated, so we'll need to think about compositing in screen space as well as decals")

- **Screen-space content** (labels, UI marks, selection outlines) is composited after the traced image, as the rasterizer composites it (proposal).
- **Draped content** (lines, polygons, imagery and classification on terrain and tiles) must be evaluated at every hit, not only primary ones, so a draped road shows in a reflection. CS-654's surface projection resolves projections against a screen-space prepass in the rasterizer. The tracer needs the same projections in world space at a hit point. So CS-654's projection kinds are expressed as IR functions of a world position, which both renderers call (proposal).
- **In the hybrid configuration,** primary hits come from the rasterizer with its drapes and decals. Secondary hits evaluate the same IR projection functions.

## Constraints

- **WebGPU has no hardware ray tracing today.** Traversal runs in WGSL compute until it does (owner). The traversal sits behind the acceleration seam (`packages/core/src/streaming/acceleration.ts`; CS-344, CS-345, CS-346) and a profile feature, `rayQuery`, that a future WebGPU ray-tracing extension or a native backend switches on (proposal). As far as the chief of staff knows, no web-compatible path to ray-tracing hardware exists today. The builder checks this when they start.
- **Optional native backends** (owner: "might someday pave the way" to OptiX). OptiX itself is CUDA and driver code, so it won't run in WebAssembly. A native host could run the same IR programs on OptiX, Vulkan ray tracing or Metal ray tracing. The program model must not rule that out (proposal).
- **User code reaches the engine only as Cesium IR** (CS-1400). Ray generation, closest hit, any hit, miss, intersection and callables are all IR functions. The bounce loop, ended by Russian roulette, belongs to the engine. Programs may use loops bounded by a constant, as the IR gains them (CS-1136; CS-68, CS-1325). An intersection program's Newton iterations or sphere-tracing steps are such loops (chief of staff's call, correcting an earlier "loop-free").
- **IR composition** (CS-1407):
  - abstract rates;
  - named outputs with no slots;
  - time as declared inputs with named clocks (CS-1415): scene time drives shutter sampling and motion blur, and engine time feeds only presentation effects;
  - bit-for-bit agreement across CPU evaluators is open (CS-1414, waiting on spike CS-1413).
- **Ownership and handles** (CS-1049). The tracer's per-world state (BVHs, light lists, material tables) lives in the device's world mirror and ends through it. Nodes refer to one another by generational handles. GPU memory ends through `destroyGpu`. Its inlets, if any, follow the inlet table and the one byte budget.
- **Precision.** Float32 on the GPU. The TLAS is camera-relative with high and low origins, as the rasterizer is (`docs/design/ray-queries-and-path-tracing.md`).
- **Streaming: rays ask for the detail they need** (owner: "yeah, i like that approach"):
  - **Footprint-driven detail.** The level of detail a hit needs follows the ray's footprint (ray cones or differentials), not the camera. A wide secondary ray after a rough bounce is correctly served by a coarse level, as mip filtering is.
  - **Hits drive selection.** A path vertex that lands on a tile whose geometric error exceeds its footprint requests that tile's refinement. The requests feed the same benefit-per-byte budget the rasterizer uses (CS-317, CS-322). Selection is per world, the union of its views' cameras and their paths. This is a new interface for the streaming and budget items: GPU hit feedback into tile selection.
  - **Progressive refinement with local resets.** Each pixel keeps a small signature of the tiles its paths touched. When a tile refines, only the pixels whose paths hit it reset their accumulation.
  - **Stated accuracy.** An image reports "geometry still refining" until the tiles its paths need have settled, then "converged to this sample count". The reference preset waits for settled geometry before it calls itself converged.
  - **Food for thought, not designed in** (owner): scheduling rays around tiles not yet resident, parking a path until its tile arrives while other rays run (memory-coherent ray tracing, Pharr et al., 1997). Network time against tick time may make this not matter. A measurement decides later.
  - Each tile's BVH is charged to the shared budget, measured by the engine (CS-1406).
- **No bindless textures in WebGPU.** Texture sets go into arrays or atlases (`docs/design/risks.md`; CS-354).
- **GPU safety** (AGENTS.md). Every traversal and shading loop is bounded by a constant, with an early break. Every buffer index is clamped. A traversal stack has a constant maximum depth, and overflow is reported, never undefined.

## Approaches considered

1. **Wavefront (chosen by the owner).** Separate compute passes: generate rays, extend (traverse), shade grouped by program, shadow rays, accumulate.
   - User programs stay small, loop-free IR functions.
   - WebGPU's lack of recursion doesn't matter.
   - It scales to many materials and content kinds, and grouping by program keeps execution coherent.
   - Cost: memory traffic for the ray queues, and more passes per frame.
2. **Megakernel** (not chosen). One compute shader runs the whole path loop with every program inlined.
   - Simple and fast for small scenes.
   - But it puts the bounce loop inside generated code, against the IR's loop rule.
   - It recompiles whenever the set of programs changes, and diverges as programs multiply.
3. **Hybrid only** (not chosen as the core; kept as a configuration, owner). The rasterizer draws primary visibility into a G-buffer, and the tracer handles secondary bounces.
   - The fastest, and primary hits match the rasterizer exactly.
   - But primary hits can't come from the traced camera model (depth of field, a physical lens, spectral primaries).

## The design, as decided

- **A renderer per view.** A view chooses the rasterizer or the tracer, as CS-347 proposed. Both share the device's tables: geometry arena, materials, draw records, transforms, instances, lights. The WebGPU device's tables are split from its raster passes so the tracer can read them.
- **Program types:**

  | Program | Job | Inputs | Outputs |
  | --- | --- | --- | --- |
  | Ray generation | The camera model (CS-1125) | Pixel, sample, scene time | A ray and an initial payload |
  | Closest hit | A material's emission, and sampling and evaluating its scattering | Hit, ray, payload, random state | Updated payload, and the next ray or termination |
  | Any hit | Alpha cutouts and shadow transparency | Hit | Accept or ignore |
  | Miss | Sky and environment | Ray, payload | Updated payload |
  | Intersection | Custom primitives: B-reps, discs, splats, implicit surfaces | Ray, primitive | Hit or none |
  | Callables | Shared functions | Their own declared inputs | Their own declared outputs |

  The payload type is declared by the program set, so RGB and spectral are the same machinery.

- **Materials: both forms** (owner, "Both"):
  - **The default is entry points.** A material is a set of IR entry points the engine calls: emit, sample, evaluate, pdf, and a luminance of the payload. The engine then owns multiple importance sampling and reservoir resampling as settings, as pbrt and Mitsuba do.
  - **The expert form is a raw closest hit.** It does its own sampling, OptiX style, and opts out of the engine's light-sampling settings. The engine says so in its diagnostics.
- **Any hit may read and write the payload,** as in OptiX, for colored shadow transparency and thin media. Gaussian splats use an engine-side ordered collection of the k closest hits, with k bounded by a constant, blended by their program (chief of staff's call).
- **The public program API is in the first deliverable, and the tracer drives IR features** (owner: "public from the start, i want the tracer to drive IR features"):
  - The IR features the programs need go on the tracer's critical path: struct payloads, random-number state, texture reads through arrays or atlases, callables, constant-bounded loops, and compiling to WGSL compute.
  - The tracer's programs join CS-1402's shader corpus, which orders the IR's gap list (CS-65 textures, CS-68 loops, CS-69 structs).
  - The program types, the payload declaration and the material entry points go through the public API review (CS-102), with examples and `api/surface.txt`.
- **The film** converts payloads to linear HDR (XYZ or the engine's working space) and accumulates. The observer takes it from there for exposure and glare, as for the rasterizer.
- **Progressive accumulation.** A view reports its samples, restarts when the camera or scene time changes, and refines while nothing does. It is a refinement source, as CS-347 proposed.
- **Queries stay independent of the renderer,** through the ray seam: picks, heights, measurement.

## Calls the chief of staff made (for the owner to check)

- **One acceleration structure.** The tracer and the ray queries (picks, heights, measurement) share one acceleration structure. CS-344, CS-345 and CS-346 come first, and the tracer builds on them.
- **The denoiser runs internally first,** as an engine graph stage. Extending the public post-stage interface for its inputs (render products, history buffers) goes to CS-102.
- **The rasterizer's reach.** The first slice adds world-space projection functions for the tracer, plus a world-space index of draped features, a new structure. Moving the rasterizer's own material shading and draped-content prepass onto the shared IR functions is separate work.
- **Spectral isn't ruled out, but the first slice is RGB.** The film's conversion is declared with the payload type, as a film program. Upsampling RGB to spectra for textures, lights and sky belongs to a later spectral item.
- **Real-time is measured, not targeted.** The done-when reports measured cost per preset on named Dyno scenes (a glTF scene and a 3D Tiles city, at stated resolutions and samples per pixel), with no fixed bar, since real-time is configuration (owner).
- **Programs may use loops bounded by a constant** (above).

## Left to the builder

- **The wavefront's layout:** queue formats, compaction, sorting hits by program, and how many passes per bounce.
- **The BVHs:** the BLAS build, in a worker at decode or on the GPU; the TLAS rebuild each tick; their memory charge (CS-1406: measured by the engine).
- **The light-sampling defaults,** and a ReSTIR variant for the interactive preset.
- **The denoiser itself** (an SVGF-style filter first, or another), as long as it runs in the post pipeline on linear HDR.
- **The first content slice and examples,** within the content list above.
- **How the hybrid configuration** hands primary hits from the rasterizer's G-buffer to the wavefront.

## Not in this design

- **Offline rendering of frame sequences** (owner: "offline as a different path, supported through the engine"). The engine renders a sequence of frames from any renderer at fixed scene-time steps, for example a rasterizer beauty pass at one frame per second, made into a video. It is its own item, because it serves every renderer.
- Hardware ray tracing on the web, until an extension exists.
- A native backend.

## Related

- CS-347 (the progressive path-tracer view, which this design replaces in scope).
- CS-344, CS-345 and CS-346 (ray queries and acceleration structures), under CS-535 (rays query the scene on the GPU).
- CS-813 (render products) and CS-1125 (the physical camera ray model).
- CS-654 and CS-1334 (surface projection), CS-1400 (user code as IR), CS-1407 (IR composition) and CS-1049 (lifetime and boundary).
- CS-322 and CS-317 (budgets).
