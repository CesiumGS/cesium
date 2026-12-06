# cesium-runtime and Cesium Native: the boundary, the native interface, the integrations, and the build (design note, 2026-12-04)

**What this holds:** The design CS-1457 asks for, and CS-1652's c1. It maps Cesium Native's libraries against cesium-runtime's crates (section 2) and lays out how the two could relate (section 3). It places the boundary between them (section 4) and designs the native interface (section 5). It says how Cesium for Unreal, Cesium for Unity, Cesium for Omniverse and our own native viewer would consume it (section 6), and how the two build and release together (section 7). It lists what native consumers make public earlier, for CS-102 (section 8). Each choice is given as options with a recommendation. The owner's three decisions, for CS-1652's c2, c3 and c4, are written out in section 9 so the main session can file them as they stand. **The note settles none of them, and nothing here is built.**

**Read first:** "At a glance" (section 1), "How they could relate" (section 3), the decisions (section 9) and "Not decided here" (section 12).

**What it read.** Main at `0e4197641a`, 2026-12-04. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Every fact about Cesium Native, the integrations and outside tools cites a source in section 11 by its number (S1, S2…), with its URL, the file or section, and the date it was read. The repositories were read on their default branches at the commits section 11 names. "Can't tell" means the sources read don't say. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 9.

**Its inputs:**

- CS-1457's done-when, and the owner's words of 2026-11-26: "Does cesium-runtime replace cesium-native? is cesium-native a thin shell around cesium-runtime? do cesium for unreal/unit/omniverse consume cesium-runtime natively? all to sort out."
- CS-1652, shaped with the owner on 2026-12-04. The owner is the product manager for Cesium Native and the integrations too: "my decisions, i am the PM for all of those teams, too". So whatever an option asks of those teams is a decision for the owner here, and nothing goes to CS-19.
- The WGSL restructure (CS-1458 A, [wgsl-input.md](wgsl-input.md)): WGSL is the engine's input, Slang the authoring format; cesium-runtime lowers styles to a private tree and hands a viewer WGSL, declarations and data. There is no public Cesium IR (CS-1539 A).
- CS-1671 A (2026-11-30): styling that crosses a trust or product boundary is declarative only; Slang and WGSL are for trusted code. A third-party engine is such a boundary. The language itself is CS-1672's design.
- The runtime's shape: CS-1129 A (one Rust workspace, WebAssembly for browsers, a C interface for other engines), CS-1131 (the runtime plans and compiles; the viewer executes), CS-1434 A and CS-1435 (the crates), CS-1455 (the back-end seam, with naga's native writers behind a cargo feature), CS-1436 B and CS-1437 (a tileset's JSON parsed and flattened in the runtime into a versioned tile table).
- CS-1649 (planned, needs this item): which parts of tile selection and decoding move into cesium-runtime.
- CS-806 (proposed): Cesium Native in WebAssembly as an optional source behind the content-source seam, and [content-source-seam.md](content-source-seam.md), "An outside tiling engine (CS-806) is a source kind".
- `docs/design/ir-reuse.md` on `hitld/CS-1438-ir-reuse` (dropped on 2026-11-28 under CS-1458, read with `git show` for its naga measurements only).

## 1. At a glance

The recommended end state (option E of section 3), as a picture:

```text
 Cesium for Unreal      Cesium for Unity      Cesium for Omniverse         our native viewer (option B of 6.4):
 (C++, Unreal's         (C# over C++,         (C++, Python bindings,       2.0's TypeScript engine on a
  materials)             Shader Graph)          MDL)                        native WebGPU (wgpu or Dawn)
        \                     |                      /                                |
         \                    |                     /                                 |
          +---- Cesium Native's C++ API (Tileset, IPrepareRendererResources,          |
          |     CesiumGltf::Model, ITaskProcessor, IAssetAccessor): unchanged          |
          |     Native keeps: glTF reading, ion and iTwin clients, overlays,           |
          |     geospatial math, quantized mesh, vector data                           |
          |                                                                            |
          +---- C interface (job-shaped, plain data) ----+          WebAssembly job types
                                                         v                  v
                         cesium-runtime (Rust): the one implementation of styling (step 1),
                         the tileset's tree as a tile table (step 2), and selection if
                         CS-1649 moves it into the runtime (step 3)
```

| Choice | Recommendation | Status | Where |
| --- | --- | --- | --- |
| How the two relate (c2) | E. A shared core: Native keeps its API and types; the runtime becomes the one styling, tile-table and (maybe) selection code, in gated steps | Open | 3, 9.1 |
| Who decodes tiles | The tile table: the runtime, for both. glTF payloads: each side's own | Design | 4.1 |
| Who evaluates styles and plans | The runtime, always | Decided (CS-1129, CS-1131, CS-1671) | 4.2 |
| Who owns threads and memory | The host: the runtime starts no thread, does no I/O, and returns buffers the caller releases | Design | 4.3, 4.4 |
| The native interface | A C interface over the same job types and plain-data payloads as the WebAssembly module; a generated header | Open | 5, 9.3 |
| How each integration consumes it (c3) | Through Native, with no direct use of the C interface | Open | 6, 9.2 |
| What reaches each engine's shaders (c3) | Data first: per-feature result columns through each integration's metadata path; naga's HLSL later, for Unreal and Unity only | Open | 6.3, 9.2 |
| Our native viewer (c3) | 2.0's engine on a native WebGPU, after a spike | Open | 6.4, 9.2 |
| Rust inside CMake (c4) | Prebuilt static libraries for releases; Corrosion for development | Open | 7.1, 9.3 |
| Versions across repositories (c4) | The runtime's own 0.x line, outside 2.0's lockstep; Native pins one exact version per release | Open | 7.3, 9.3 |
| CS-806, Cesium Native in WebAssembly (c4) | Dropped under E | Open | 7.4, 9.3 |

## 2. What each has today

### 2.1 Cesium Native

Cesium Native is "a set of C++ libraries for 3D geospatial" that "powers Cesium's runtime integrations for Cesium for Unreal, Cesium for Unity, Cesium for Omniverse, and Cesium for O3DE" (S1). Its libraries, by the README's table (S1), with v0.67.0's renames (S2: the old `Cesium3DTilesContent` is now `Cesium3DTiles`, the old `Cesium3DTiles` is now `CesiumTilesetJson`, and `GltfConverters` moved to the new `CesiumGltfConverters`):

- **Tile streaming:** `Cesium3DTilesSelection` ("Runtime streaming, level of detail selection, culling, cache management, and decoding of 3D Tiles"), `Cesium3DTiles`, `CesiumTilesetJson` and its reader and writer, `CesiumQuantizedMeshTerrain`.
- **glTF:** `CesiumGltf` (the model types), `CesiumGltfContent`, `CesiumGltfConverters`, `CesiumGltfReader` (including `KHR_draco_mesh_compression` and other extensions), `CesiumGltfWriter`, `CesiumImage`.
- **Overlays and vectors:** `CesiumRasterOverlays`, `CesiumVectorData` (GeoJSON and other vector data), `CesiumVectorOverlays`.
- **Services:** `CesiumIonClient`, `CesiumITwinClient`, `CesiumClientCommon`, `CesiumCurl`.
- **Foundations:** `CesiumAsync`, `CesiumGeometry`, `CesiumGeospatial`, `CesiumUtility`, `CesiumJsonReader` and `CesiumJsonWriter`.

What matters for the boundary:

- **It renders nothing.** It hands each tile to the integration as an in-memory glTF model, and the integration renders it, by implementing `IPrepareRendererResources` (S8). That interface has `prepareInLoadThread`, called "in the load thread", `prepareInMainThread`, called from the thread that updates the view, and `free` (S5).
- **The host owns the threads and the network.** `TilesetExternals` holds the asset accessor, the renderer-resources interface, the `AsyncSystem`, the credit system and a logger (S4). `AsyncSystem` is built over an `ITaskProcessor` whose one method, `startTask`, runs a function on a background thread; integrations implement it with "a thread pool, task graph, or similar functionality that their application already contains", and the host calls `dispatchMainThreadTasks` periodically (S9, S10). Each of the three integrations implements its own task processor (S17, S24, S28).
- **The view loop:** `Tileset::updateViewGroup` returns a `ViewUpdateResult` with the tiles to render, and `loadTiles` must be called periodically (S6). Its options include `maximumScreenSpaceError` (16 by default) and `maximumCachedBytes` (512 MiB by default) (S7).
- **The glTF types are generated** from the standards' JSON schemas (`ModelSpec`, `Model`), with `EXT_structural_metadata` and `EXT_mesh_features` types and hand-written views (`PropertyTableView`, `PropertyTextureView`, `PropertyAttributeView`, `FeatureIdTextureView`) (S11).
- **It has no 3D Tiles styling language.** A search found only vector-data color styles (`CesiumVectorData/VectorStyle.h`), a styling interface for vector overlays (`VectorStylingProvider.h`), and the `BENTLEY_materials_line_style` and `point_style` glTF extension classes (S12).
- **It is C++ only, with no C interface:** a search for `extern "C"` found none (S13). It builds as C++20, with CMake 3.15 or later and dependencies from vcpkg, linked statically, and static linking is required on Windows (S3).
- **It builds for WebAssembly with Emscripten,** with threads (`-pthread`, `-sPROXY_TO_PTHREAD`), in 32-bit and 64-bit memory, and CI builds it (S14). The work was for Cesium for Unity's Web platform (S31), which requires native multithreading and COOP and COEP headers (S26).
- **It is pre-1.0, with no backward-compatibility measures:** "Breaking changes can be made without warning", documented in CHANGES.md, until v1.0.0 (S15). Releases are tagged `vX.Y.Z` and have come about monthly; the release schedule names a coordinator near the first of each month in 2027, and the Unity and Unreal integrations are updated with each release (S15).

### 2.2 cesium-runtime

_Checked_ (`cesium-runtime/README.md`, `cesium-runtime/Cargo.toml`, each crate's `Cargo.toml`): a Rust workspace at `cesium-runtime/`, version 0.1.0, Rust 1.100.0 pinned, Apache-2.0, `publish = false`, release profile with `panic = "abort"`. Its crates:

- `cesium-style-tree`: the private style tree, with no serialized form and no version. Empty.
- Four front ends over it, all empty: `cesium-front-3d-tiles-style`, `cesium-front-maplibre`, `cesium-front-shapefile`, `cesium-front-mvt`. The declarative expressive language (CS-1672) will be another.
- `cesium-shader`: naga `=31.0.1`, since CS-1909 (WGSL in, GLSL out) for trusted engine and host shaders only. CS-1455 adds Metal, HLSL and SPIR-V writers behind a cargo feature.
- `cesium-styling`: the styling runtime. One trivial job, `scale_column`.
- `cesium-3d-tiles`: the new 3D Tiles decoder. Empty; CS-1437 fills it with the tile table.
- `cesium-runtime-wasm`: the WebAssembly module, "a plain C interface over the crates, with no bindings generator", which "serves another engine's C caller later" (the README's crate table for the first quote, and `crates/wasm/src/lib.rs`, its header comment, for the second).

What it promises a viewer is "its job types and the plain data they take and return" (README, "The style tree is private"). Its jobs are pure functions of their payload on a host's worker, with columns transferred in and out and no shared memory (README, "How a viewer runs it"). It ships only inside `@cesium/core`, with no public name or version, until it moves to its own repository, `cesium-runtime` (README, top).

### 2.3 Where they overlap, and what each lacks

| Area | Cesium Native (S1, S2) | cesium-runtime (2.2) | Overlap |
| --- | --- | --- | --- |
| Tileset JSON and the tile tree | `CesiumTilesetJson`, `Cesium3DTilesSelection` | The tile table (CS-1437, planned) | **Yes, once CS-1437 lands** |
| Tile selection, LOD, culling, cache | `Cesium3DTilesSelection` | Only if CS-1649 moves it; today 2.0's TypeScript (`streaming/`) | **Yes, if CS-1649 moves it** |
| Request scheduling and the network | `IAssetAccessor`, `CesiumCurl` | None: the host fetches (2.0's `host.fetch`) | No |
| glTF and 3D Tiles payload decoding | `CesiumGltfReader`, `Cesium3DTiles`, `CesiumGltfConverters` | Only if CS-1649 moves it; today 2.0's TypeScript decoders | **Yes, if CS-1649 moves it** |
| glTF and metadata types | `CesiumGltf` (generated), the property views | None | No |
| Quantized-mesh terrain | `CesiumQuantizedMeshTerrain` | None (2.0's TypeScript) | No |
| Raster and vector overlays | `CesiumRasterOverlays`, `CesiumVectorOverlays`, `CesiumVectorData` | Vector preparation: shaping, label candidates, collision (CS-1650) | Partly: vector data in both, by different methods |
| ion and iTwin clients | `CesiumIonClient`, `CesiumITwinClient` | None (2.0's TypeScript resolvers) | No |
| Geospatial math | `CesiumGeospatial`, `CesiumGeometry` | None (2.0's `@cesium/frames`, `@cesium/crs`) | No |
| Styling languages | None (S12) | The front ends, the tree, the CPU evaluator by columns, the WGSL writer | No: **only the runtime has it** |
| Shader translation | None | `cesium-shader` (naga) | No |
| Threads | Host's `ITaskProcessor` (S9) | Host's worker pool, as job types | Same principle: the host owns them |
| A C interface | None (S13) | A plain C interface, for WebAssembly today | No |
| WebAssembly | Emscripten, with threads (S14) | `wasm32-unknown-unknown`, no shared memory | Both build for it, under different constraints |

So today the runtime has what Native lacks (styling, shader translation, a C interface), and Native has nearly everything else. The overlap is created by plans: CS-1437 for the tile table, and CS-1649 if it moves selection and payload decoding into the runtime.

## 3. How they could relate (c2)

The owner's three options, and two the reading turned up:

- **A. cesium-runtime replaces Cesium Native.** The integrations call the runtime's C interface directly, and Native is retired. The runtime grows everything Native has: selection, decoding, the glTF types, overlays, the ion and iTwin clients, geospatial math. Each integration rewrites its loading and its `IPrepareRendererResources` implementation (S17, S24, S28) against a new interface.
- **B. Cesium Native becomes a thin C++ shell over the runtime.** Native keeps its public C++ API, and everything behind it moves into the runtime: selection, decoding, the cache. Native converts the runtime's decoded content into `CesiumGltf::Model` for the integrations, since that is what `IPrepareRendererResources` receives (S5, S8): a copy per tile, and two type systems for one tile.
- **C. Side by side.** Native keeps all it has and calls the runtime for styling only. The browser and native engines keep two implementations of the tileset's tree and of selection: the runtime's (or 2.0's TypeScript) and Native's.
- **D. One tiling engine in C++** (the reading turned it up: Native already builds for WebAssembly, S14). Native in WebAssembly becomes 2.0's tile pipeline, CS-806 as the default rather than an option, and the runtime keeps styling and vector preparation. This reverses CS-1436 B ("Yes, in the runtime") for the tile table, and Native's WebAssembly build uses threads (S14) where 2.0 may not require shared memory (_checked_, `docs/design/job-system.md`, "Shared memory, detected").
- **E. A shared core, in gated steps** (the reading turned it up). Native keeps its C++ API, its glTF and metadata types, its clients, overlays and geospatial math. The runtime becomes the one implementation of what must agree across engines or costs most to write twice, in three steps, each behind Native's existing API:
  1. **Styling:** Native passes the runtime a style and a content's feature table and gets result columns back (section 4.2). This step is option C.
  2. **The tileset's tree:** Native's tileset JSON parse and implicit tiling move onto the runtime's tile table (CS-1437), so both engines read one tree the same way.
  3. **Selection,** only if CS-1649 moves selection into the runtime for 2.0.

  Payload decoding (glTF, Draco, meshopt, KTX) stays each side's: Native decodes into `CesiumGltf::Model`, which is its API, and the browser decodes as CS-1649 decides. Each step is gated: a parity test loads the same tilesets through the old and new paths and gets the same tiles or the same styled results (as CS-1437 already asks for the tile table), and a measurement on a native host shows no regression in load time or memory.

**Recommended: E.** It answers the owner's question "does cesium-runtime replace cesium-native?" with "no, it becomes Native's core where sharing pays", and "is cesium-native a thin shell?" with "thinner, step by step, but it keeps its API and types".

- Against A: three integrations are built on Native's API and types (section 6), and rewriting them buys no agreement between engines that E doesn't also buy.
- Against B: a full shell converts every decoded tile into a second type system for no gain in agreement; glTF decoding is format work, and agreement between engines doesn't depend on who decodes it.
- Against C: it leaves two trees and two selections forever, and the tile table's whole point (CS-1437: a format "other consumers can read") goes unused.
- Against D: it reverses an answered decision, and a threaded WebAssembly build can't be 2.0's default where cross-origin isolation can't be required.
- E's risk: step 3 ties Native's selection behavior to 2.0's needs. That is why step 3 waits on CS-1649 and is a decision of its own when it comes.

## 4. Where the boundary falls

This section assumes E. Where another option changes the answer, it says so.

### 4.1 Who decodes tiles

- **The tileset's tree:** the runtime, for both engines, as the tile table (CS-1437): a struct of arrays plus a string table, versioned. Under A and B too. Under C, Native keeps its own; under D, Native decodes for both.
- **glTF and 3D Tiles payloads:** each side's. Native's `CesiumGltfReader` for the integrations (S1). For 2.0, what CS-1649 decides. Under B, the runtime decodes for both and Native converts.
- **Images and terrain:** each side's (`CesiumImage`, `CesiumQuantizedMeshTerrain` in Native; 2.0's own).

### 4.2 Who evaluates styles and plans

The runtime, under every option: CS-1129 A put styling in the runtime, CS-1131 has it plan and compile while the viewer executes, and CS-1671 A makes styling across a product boundary declarative, which is what a front end into the runtime's tree evaluates exactly on the CPU.

For a native host, a style job is:

- **In:** the style's text and its language, the content's schema (property names and types, from `EXT_structural_metadata`), the feature table's columns (borrowed for the call), the viewer's capabilities (section 6.3), and the viewer inputs the style reads (`styling-runtime.md`, section 4.3).
- **Out:** result columns per feature (`show`, `color`, `opacity`, `size`, `offset` as `StyleOutputs` names them, CS-1205; and the discrete results, `filter` and `category`), plus, only for a viewer that takes shader code, the style stage's WGSL with its declarations and uniform slots (`wgsl-input.md`, section 3.2).

A compiled style is a handle: compiled once per style and schema, immutable, and usable from any thread. Evaluating it over a tile is one call per tile, never one per feature (`wgsl-input.md`, section 6.4).

### 4.3 Who owns threads

- **The runtime starts no thread** and holds no global lock. Every call runs to completion on the caller's thread, and calls on different handles may run at once. In the browser, the host runs them as job types on its worker pool (as today); in Native, inside tasks on the host's `ITaskProcessor` (S9), for example in `prepareInLoadThread`'s load thread (S5).
- **Nothing in the runtime needs the main thread.** Applying results to the engine (uploading columns, swapping a material) is the integration's, on its main thread, as `prepareInMainThread` already is (S5).
- **Cancellation is the host's:** a job is a pure function, so canceling means not running it, or dropping its result.
- Under D, Native's WebAssembly build brings its own threads (S14), which is part of why D is not recommended.

### 4.4 Who owns memory, and I/O

- **Inputs are borrowed** for the length of a call. The runtime never keeps a pointer into a caller's buffer after it returns.
- **Outputs are the runtime's,** in buffers it allocates and the caller releases through one call. A result handle says how many bytes it holds, so the host counts them against its own budget (Native's `maximumCachedBytes`, S7; 2.0's one byte budget across sources, `content-source-seam.md`, "The budget, shared by every source").
- **The runtime does no I/O.** The host fetches bytes (Native's `IAssetAccessor`, S4; 2.0's `host.fetch`) and passes them in. So credentials, proxies and caching stay the host's.
- **A host allocator** (engines often count memory through their own) is left out of the first interface, and added as an optional hook if an integration asks. _Design._

## 5. The native interface

### 5.1 Its form

- **A. A C interface over job-shaped calls** (recommended). The same job types and plain-data payloads as the WebAssembly module, behind `extern "C"` functions, in a new crate beside `cesium-runtime-wasm`. Its header is generated by cbindgen, which "creates C/C++11 headers for Rust libraries which expose a public C API" (S33), committed, and checked in CI so a change to it is a visible diff (as `api/surface.txt` is for 2.0). One interface serves browsers and native hosts, and C++, C# (Unity, S23) and Python (Omniverse, S28) all reach C.
- **B. A cxx bridge** to C++ (S34): a checked bridge, so the Rust side can be safe code, but C++ only. cxx's README says the C++ side stays unsafe ("100% of C++ code is unsafe"), so the bridge doesn't make the C++ callers safe.
- **C. Rust crates only,** for Rust consumers. Native and the integrations are C++, so this can't be the only form.
- **D. A message interface:** one entry point, with payloads in a serialized schema (FlatBuffers or similar). It versions well, but adds a serialization dependency and a copy, where plain arrays need neither.

Recommended: **A for C and C++ hosts, and the crates directly for Rust hosts** (a native viewer in Rust, if option A of section 6.4 is ever chosen). The form is the owner's to decide, with c4 (section 9.3), since outside products build on it.

### 5.2 Ownership and lifetimes, as a sketch

```c
// Sketch to fix ideas, not an API.
typedef struct cr_style cr_style;    // compiled style: immutable, any thread
typedef struct cr_result cr_result;  // a job's output: owned by the runtime until freed

uint32_t cr_version(void);           // the C interface's version (as cesium_runtime_version today)

cr_status cr_style_compile(const cr_style_source* source,  // text, language, schema
                           const cr_viewer_caps* caps,      // e.g. no shader code (section 6.3)
                           cr_style** out, cr_message* error);
void cr_style_release(cr_style* style);

cr_status cr_style_evaluate(const cr_style* style,
                            const cr_feature_table* table,  // borrowed columns, this call only
                            const cr_viewer_inputs* inputs,
                            cr_result** out, cr_message* error);
size_t cr_result_bytes(const cr_result* result);            // for the host's budget
const cr_column* cr_result_column(const cr_result* result, cr_output name);
void cr_result_release(cr_result* result);
```

- Every handle has one release call, and a handle's buffers live until it is released.
- **Errors are values:** a status and a message the caller provides room for. **A panic never crosses the boundary:** each export catches an unwind and returns a status. Today's release profile aborts on a panic (`cesium-runtime/Cargo.toml`, `panic = "abort"`), which is fine in a browser worker but would end an editor or a game. So the native library builds with unwinding, or the runtime proves it can't panic. _Design._

### 5.3 Versioning

Three things carry versions, each by the rules `styling-runtime.md` section 8 gives (a version, additive minor versions, refusal by name on a major mismatch):

- **The C interface:** its functions and their ownership rules, by `cr_version()`. The module already reports and checks its version (`cesium_runtime_version`, _checked_, `crates/wasm/src/lib.rs`).
- **The payload formats:** the tile table (CS-1437), the feature-table input, the result columns, the plan (CS-1136), the output primitives' layouts and the viewer-input interface (`styling-runtime.md`, sections 4.2 to 4.4).
- **The styling languages:** each front end's language and version (CS-1672 for the declarative language; 3D Tiles 1.x styling; MapLibre expressions).

The private tree is not among them, and never crosses the interface (CS-1539 A). Until 1.0, hosts pin one exact version, as 2.0 does today and as Native's 0.x policy, which allows breaking changes without warning (S15), makes necessary.

## 6. How each integration would consume it (c3)

### 6.1 What each has today

| Part | Cesium for Unreal | Cesium for Unity | Cesium for Omniverse |
| --- | --- | --- | --- |
| How Native comes in | A git submodule, built with CMake into static libraries under `Source/ThirdParty`, linked by `CesiumRuntime.Build.cs` (S16) | A git submodule under `native~`, built with CMake; static libraries "eventually built into shared libraries" (S22) | A git submodule, built with CMake (`EXCLUDE_FROM_ALL`) (S28) |
| Language at the boundary | C++ | C# over C++ through Reinterop, a Roslyn source generator that writes the interop layer (S23) | C++, with Python bindings through pybind11 (S28) |
| Its `IPrepareRendererResources` and task processor | `UnrealPrepareRendererResources`, `UnrealTaskProcessor` (S17) | `UnityPrepareRendererResources`, `UnityTaskProcessor` (S24) | `SubsystemPrepareRendererResources`, `TaskProcessor` (S28) |
| Shader system | Unreal materials: base materials, material layers and blends (`ML_CesiumGltf`, `MLB_DitherFade`), feature-ID material functions, and some `.usf` shaders (S18). The Custom material expression takes HLSL (S21) | Shader Graph assets for URP and HDRP, and a hand-written point-cloud shader (S25). The Custom Function node takes HLSL, as a file or a string (S27: the Shader Graph 17.0 manual, for Unity 6; Cesium for Unity pins Shader Graph 12.1.6, per its `package.json` at the commit read, S25) | MDL: `cesium.mdl`, with functions that read feature IDs and properties (S29); Omniverse's materials are MDL, and MaterialX through an MDL back end (S30) |
| Metadata to the GPU | `UCesiumFeaturesMetadataComponent` chooses feature IDs and properties to encode in textures and generates a material layer to read them (S18) | Metadata in C# (S25). Its tile-preparation code keeps feature-ID and property-texture images in CPU memory to read them by feature ID (`UnityPrepareRendererResources.cpp`, S24), which points to a CPU path; a GPU path: can't tell | MDL property functions (S29) |
| Styling today | A Blueprint styling provider: `EvaluateStyle(propertyTable, featureId)` returns `bShow` and `Color` per feature (S19) | None found: can't tell | No style language found. The code has "styleable properties" (`MetadataUtil.cpp`, `FabricMaterialDescriptor.h`, S28): metadata exposed to MDL materials, so a user styles through the material (S29). Whether it covers per-feature show and color: can't tell |
| Platforms | Win64, Mac, Linux, Android, iOS; the three most recent Unreal versions (S20) | Windows (x86-64), macOS, Android, iOS, UWP and Web; Web needs native multithreading and COOP and COEP (S26) | Linux and Windows (S28) |

### 6.2 Through Native, or directly

- **A. Through Native** (recommended for all three). They already depend on Native's API, task processor and types (6.1). Under E the runtime is behind Native's API, so an integration gains styling without touching the C interface. Unity's C# and Omniverse's Python keep reaching C++ as they do today.
- **B. Directly over the C interface,** beside Native: an integration calls the runtime for styling itself. It saves Native a pass-through, but each integration then pins two libraries whose versions must agree, and loads its feature tables twice over.
- **C. Directly, with no Native:** follows only from option A of section 3.

### 6.3 What reaches each engine's shaders

- **(i) Data only** (recommended first, for all three). The runtime evaluates every output per feature on the CPU, by columns, and the integration uploads the result columns through the metadata path it already has (Unreal's encoded feature textures, S18; Omniverse's MDL property functions, S29) to a fixed material layer that applies `show`, `color` and `opacity`. No shader code crosses. Unreal's Blueprint styling provider already has this shape, one `bShow` and one `Color` per feature (S19), so a runtime-backed provider could sit behind the same interface. The viewer says so in its capabilities (`cr_viewer_caps`: no shader code), and the runtime's planner then puts every feature-rate output on the CPU, as it already must for WebGL 2's CPU forms (CS-1135).
- **(ii) Shader code through naga, later, for Unreal and Unity.** For style outputs at the vertex or fragment rate (a ramp along a line, an isoline), the runtime's style WGSL goes through naga's HLSL writer, which has primary support for Shader Model 5.0 and later (S35), into an Unreal Custom expression (S21) or a Unity Custom Function node (S27). Native targets stay behind CS-1455's cargo feature, out of the browser's load. Open for a spike: naga writes whole modules (`wgsl-input.md`, section 5.2, for its GLSL writer), and whether its HLSL output can be cut down to a function those nodes accept, with the names an engine's material binds, is _can't tell_ until tried. CS-1438's trial measured naga's validator, the WGSL, GLSL, SPIR-V, Metal and HLSL writers and both readers together at 455,217 bytes brotli in WebAssembly (`ir-reuse.md`, section 2, on its branch); a native build's size is _can't tell_.
- **(iii) A writer for each engine's material graph** (Unreal material functions, Shader Graph, MDL). Three writers to keep in step with three engines. Not recommended.
- **Omniverse gets data only** under any option: naga has no MDL writer (S35's list), and MDL is Omniverse's material language (S30).

### 6.4 Our own native viewer

- **A. A Rust viewer on wgpu,** using the runtime's crates directly (no C interface) and the engine's Slang-authored WGSL. wgpu "runs natively on Vulkan, Metal, D3D12, and OpenGL" (S36) and takes WGSL through naga (S36, S35). It shares the runtime and the shaders, but 2.0's TypeScript engine (scene, render graph, streaming, picks) would be written again in Rust.
- **B. 2.0's TypeScript engine on a native WebGPU** (recommended, after a spike). Deno's WebGPU is built on wgpu (S38); Node has Dawn's binding as the `webgpu` package (S39); wgpu-native offers the `webgpu.h` C API (S37) for a host of our own. It shares everything with the browser engine, and gets Metal, Direct3D 12 and Vulkan from wgpu or Dawn, which translate WGSL themselves (S36, S35 for wgpu; S40 for Dawn). So on this path CS-1455's native writers aren't needed for our own viewer; they still serve the integrations' shader path (6.3, ii) and option A. The spike checks what of the engine runs there: Web Workers and transferred buffers, WebAssembly, the worker-mode façade, fetch, and the Lab's parity suites against the browser. How much runs: _can't tell_ before it.
- **C. On one of the integrations** (Unreal, say). It shares the runtime through Native, and nothing of 2.0's engine. It is an integration, not a viewer of ours.
- **D. A C++ viewer on Native with a renderer of our own.** It shares Native and the runtime, and nothing of 2.0's engine.

Recommended: **B, gated by the spike**, with A as the fallback if the spike shows the engine can't run well on a native WebGPU. What B shares with the browser engine is the whole engine; what A shares is the runtime and the WGSL.

## 7. Build and release (c4)

### 7.1 Rust inside CMake

All three integrations build Native from a submodule with CMake (S16, S22, S28), and Native links statically (S3).

- **A. Corrosion in Native's CMake.** Corrosion imports a Cargo workspace's libraries as CMake targets (S32). Every build of Native and of each integration then needs the pinned Rust toolchain (`cesium-runtime/rust-toolchain.toml`, _checked_: 1.100.0) with a target for each platform in 6.1. Part of its cost: Corrosion v0.6 needs CMake 3.22 or newer (S32), and Native's floor is 3.15 (S3). So this option means raising Native's CMake floor, or using an older Corrosion (S32 says v0.5 needs 3.15 and gets critical backports only).
- **B. Prebuilt static libraries.** Each runtime release publishes, per platform, one static library and the generated header, hash-checked, which Native's build fetches (as a vcpkg port or a CMake download). No integration build needs Rust.
- **C. Both:** B for Native's releases and the integrations, A for developing Native against a runtime checkout. The A half carries A's CMake cost: a floor raise from 3.15 to 3.22 in Native, or an older Corrosion (S32, S3), at least for the development build.

Recommended: **C.** The runtime ships as **one** static library per platform, not one per crate, so Rust's standard library is linked once. Which Rust targets cover every platform in 6.1, and how a Rust static library links into Unity's Web build (an Emscripten archive, S26), are _can't tell_ until the build spike (section 10).

### 7.2 How the C interface is generated and versioned

- Generated by cbindgen (S33) from the C crate, committed, and checked in CI against the sources (as `npm run runtime:check` checks the committed module today, _checked_, `cesium-runtime/README.md`, "Building").
- Versioned as section 5.3 says: the interface, the payload formats and the languages separately, with exact pins until 1.0.

### 7.3 Versions across repositories

- **The runtime keeps its own version line,** outside 2.0's lockstep. It already does: its package is private and kept out of changesets (_checked_, `cesium-runtime/README.md`, top), and the workspace's version is the module's (`[workspace.package]`, _checked_).
- **Native pins one exact runtime version per release,** and states it in CHANGES.md. Native releases about monthly and updates the Unity and Unreal integrations with each release (S15). A runtime change Native needs is a runtime release first.
- **2.0 pins one exact version,** as it does today.
- **Where the runtime lives when Native first takes it.** Native shouldn't build from a folder inside 2.0's repository. So the runtime moves to its own repository, `cesium-runtime` (the plan since CS-1324), before Native's first release that links it. The timing is the owner's (section 9.3).

### 7.4 Where Cesium Native in WebAssembly (CS-806) fits

| Option of section 3 | CS-806 |
| --- | --- |
| A: the runtime replaces Native | Dropped: nothing to host |
| B: Native as a thin shell | Dropped: 2.0 calls the runtime directly, and Native in WebAssembly adds a C++ layer over it |
| C: side by side | Kept as proposed: an optional source for hosts that want Native's selection in the browser |
| D: one C++ tiling engine | Becomes the main path, and must meet 2.0's rule that nothing requires shared memory, which its threaded build (S14) doesn't today |
| E: a shared core (recommended) | Dropped: 2.0 gets the shared core from the runtime directly, and what else Native would bring (selection, the ion client) 2.0 has in TypeScript or moves to the runtime by CS-1649 |

## 8. What becomes a public commitment earlier, for CS-102

Native consumers make these public the day an integration ships on them, earlier than 2.0's own API freeze at beta.1 (CS-531). CS-102 reviews 2.0's public API; these are the runtime's, so the review covers them with 2.0's or names a sibling review. _Design:_ the list is this note's; whether CS-102 takes them is the main session's.

1. **The C interface** (section 5): its functions, handles, ownership rules, status codes and `cr_version()`.
2. **The payload formats:** the tile table (CS-1437), the feature-table input, the result columns, and the viewer's capabilities.
3. **`StyleOutputs`' names and meanings** (CS-1205): `show`, `color`, `opacity`, `size`, `offset`, and the discrete `filter` and `category`, with color as linear-light sRGB with straight alpha (CS-1141). An integration's material reads them.
4. **The declarative styling language** (CS-1672), its version and its limits, since content carries it to every engine.
5. **The viewer-input interface** (`styling-runtime.md`, section 4.3): names, types, units, rates and cadences, since each engine supplies them.
6. **Feature identity** in results: how a result row names its feature, which waits on the key's encoding (CS-1081).
7. **Units and the missing value** (CS-1139, CS-1142): how a style's numbers and missing properties read in every engine.
8. **The runtime's version semantics** and how long a major version is supported.
9. **The plan format and output primitives' layouts** (CS-1136, `styling-runtime.md`, section 4.4), but only once an integration draws generated geometry. Data-only styling (6.3, i) doesn't need them.

## 9. Decisions for the owner

Each is written so the main session can file it as it stands: kind `decision`, `decider: owner`, project CS-1648, joining CS-1652's constraints.

### 9.1 c2: How do cesium-runtime and Cesium Native relate?

**Question.** Does cesium-runtime replace Cesium Native, does Native become a thin shell over it, do they sit side by side, or something else? The owner asked on 2026-11-26: "Does cesium-runtime replace cesium-native? is cesium-native a thin shell around cesium-runtime?" Source: `docs/design/cesium-runtime-and-cesium-native.md`, section 3 (CS-1457).

**Options:**

- A. The runtime replaces Native; the integrations call its C interface directly, and Native is retired.
- B. Native becomes a thin C++ shell: its API stays, and selection, decoding and the cache move into the runtime, with Native converting decoded content into `CesiumGltf::Model`.
- C. Side by side: Native keeps everything and calls the runtime for styling only.
- D. One tiling engine in C++: Native in WebAssembly becomes 2.0's tile pipeline, reversing CS-1436 B; the runtime keeps styling and vector preparation.
- E. A shared core in gated steps: Native keeps its API, glTF types, clients, overlays and math; the runtime becomes the one implementation of styling (step 1), the tileset's tree as the tile table (step 2), and selection if CS-1649 moves it (step 3, decided again then). Each step passes a parity test and a native measurement first.

**Recommended:** E. It shares what must agree across engines without rewriting three integrations or converting every tile into a second type system. What it asks of the Cesium Native team: take the runtime as a dependency, route styling through it, then move the tileset's tree onto the tile table.

### 9.2 c3: How do Cesium for Unreal, Unity and Omniverse consume cesium-runtime, what reaches their shaders, and where does our own native viewer sit?

**Question.** For each of Cesium for Unreal, Cesium for Unity and Cesium for Omniverse: does it consume cesium-runtime through Cesium Native or directly over the C interface, and what reaches its shader system? And where does our own native viewer sit? Source: `docs/design/cesium-runtime-and-cesium-native.md`, section 6 (CS-1457).

**Options, in three parts:**

- **How each consumes it:** A. through Native, for all three; B. directly over the C interface, beside Native; C. directly with no Native (only with c2's A).
- **What reaches the shaders:** (i) data only: per-feature result columns through each integration's metadata path to a fixed material layer, for all three; (ii) (i), plus naga's HLSL for vertex- and fragment-rate style parts in Unreal's Custom expression and Unity's Custom Function node, after a spike; Omniverse stays data only, since naga writes no MDL; (iii) a writer per engine's material graph.
- **Our native viewer:** A. a Rust viewer on wgpu over the runtime's crates; B. 2.0's TypeScript engine on a native WebGPU (Deno on wgpu, Node on Dawn, or our own host on wgpu-native), after a spike; C. on one of the integrations; D. a C++ viewer on Native with a renderer of our own.

**Recommended:** through Native for all three (A); data first, then HLSL for Unreal and Unity after the spike ((i), then (ii)); our viewer on B, with A as the fallback if the spike fails. What it asks of the integration teams: a material layer that applies result columns, and, in Unreal, a runtime-backed styling provider behind the existing Blueprint styling interface.

### 9.3 c4: How do cesium-runtime and Cesium Native build and release together?

**Question.** How does the Rust runtime get into Native's and the integrations' CMake builds, what form does its native interface take and how is it generated and versioned, how do versions work across the repositories, and where does Cesium Native in WebAssembly (CS-806) fit? Source: `docs/design/cesium-runtime-and-cesium-native.md`, sections 5 and 7 (CS-1457).

**Options, in five parts:**

- **Rust in CMake:** A. Corrosion in Native's CMake, so every build needs Rust; B. prebuilt static libraries and a header per platform, per runtime release; C. B for releases and A for development.
- **The interface's form:** A. a C interface over the same job types and plain-data payloads as the WebAssembly module, with a cbindgen header checked in CI; B. a cxx bridge; C. Rust crates only; D. one message entry point with a serialized schema.
- **Versions:** A. the C interface, the payload formats and the styling languages each carry a version, with additive minors and refusal by name; until 1.0, Native and 2.0 each pin one exact runtime version; B. a single version for all three, which forces a major release for any format change.
- **Where the runtime lives:** A. it moves to its own repository, `cesium-runtime`, before Native's first release that links it; B. Native builds it from 2.0's repository until a later move.
- **CS-806:** dropped under c2's E (or A and B); kept as proposed under C; the main path under D.

**Recommended:** C for Rust in CMake; A for the interface; A for versions (separate, with exact pins); A for where it lives; CS-806 follows c2 (dropped under the recommended E). What it asks of the Cesium Native team: a fetched, hash-checked binary dependency in its build, and a runtime pin in each release's notes.

## 10. Follow-ups

For the main session to file once the decisions are answered (CS-1652's c5), each needing the decision named:

1. **work,** CS-1648: "The runtime's native C interface: a C crate over the job types, a cbindgen header checked in CI, unwinding caught at every export". Needs c4.
2. **work,** CS-1648: "A build spike: cesium-runtime as one static library in Cesium Native's CMake, through Corrosion and prebuilt, on each integration's platforms, Unity's Web build included, with a native measurement harness". Needs c4.
3. **work,** CS-1648: "Styling in Cesium Native through cesium-runtime: a style and a feature table in, result columns out, behind Native's API, with a parity test". Needs c2 and c4.
4. **work,** CS-1456: "Spike: 2.0's engine on a native WebGPU (Deno on wgpu, Node on Dawn): what runs, and the Lab's parity suites against the browser". Needs c3.
5. **work,** CS-1456: "Spike: the runtime's style WGSL through naga's HLSL writer into an Unreal Custom expression and a Unity Custom Function node". Needs c3 and CS-1455.
6. **CS-806's disposition** follows c2: dropped under E.

## 11. Sources

The four Cesium repositories were read on 2026-12-04 at these default-branch commits: cesium-native `main` at `7564c75`, cesium-unreal `main` at `5dbb352`, cesium-unity `main` at `911ea91`, cesium-omniverse `main` at `bcf98c2`; wgpu `trunk` at `a2491cf`. Line numbers are at those commits.

- **S1.** Cesium Native README, "About" (lines 9 to 18) and "Libraries Overview" (lines 61 to 89): https://github.com/CesiumGS/cesium-native/blob/main/README.md. Read 2026-12-04.
- **S2.** Cesium Native CHANGES.md, "v0.67.0 - 2026-12-01", "Breaking Changes" (the renames of `Cesium3DTiles`, `Cesium3DTilesContent` and `GltfConverters`): https://github.com/CesiumGS/cesium-native/blob/main/CHANGES.md. Read 2026-12-04.
- **S3.** Cesium Native's build: `cmake/macros/configure_cesium_library.cmake` (lines 14 to 18, `CXX_STANDARD 20`); `CMakeLists.txt` (line 1, CMake 3.15; lines 206 to 209, version 0.67.0; lines 15 to 54, vcpkg and ezvcpkg; lines 3 to 4 and 72, static linking, "cesium-native requires static linking on Windows"): https://github.com/CesiumGS/cesium-native/blob/main/CMakeLists.txt. Read 2026-12-04.
- **S4.** `Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetExternals.h` (lines 25 to 88): https://github.com/CesiumGS/cesium-native/blob/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetExternals.h. Read 2026-12-04.
- **S5.** `Cesium3DTilesSelection/include/Cesium3DTilesSelection/IPrepareRendererResources.h` (lines 60 to 175): https://github.com/CesiumGS/cesium-native/blob/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/IPrepareRendererResources.h. Read 2026-12-04.
- **S6.** `Cesium3DTilesSelection/include/Cesium3DTilesSelection/Tileset.h` (lines 236 to 449: `updateViewGroup`, `loadTiles`, the deprecated `updateView`): https://github.com/CesiumGS/cesium-native/blob/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/Tileset.h. Read 2026-12-04.
- **S7.** `Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetOptions.h` (line 57, `maximumScreenSpaceError`; line 162, `maximumCachedBytes`): https://github.com/CesiumGS/cesium-native/blob/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetOptions.h. Read 2026-12-04.
- **S8.** "Rendering 3D Tiles", introduction and "Implementing 3D Tiles Rendering": https://cesium.com/learn/cesium-native/ref-doc/rendering-3d-tiles.html (source `doc/topics/rendering-3d-tiles.md`). Read 2026-12-04.
- **S9.** `CesiumAsync/include/CesiumAsync/ITaskProcessor.h` (`startTask`) and `CesiumAsync/include/CesiumAsync/AsyncSystem.h` (the constructor over `ITaskProcessor`, `dispatchMainThreadTasks`): https://github.com/CesiumGS/cesium-native/tree/main/CesiumAsync/include/CesiumAsync. Read 2026-12-04.
- **S10.** "AsyncSystem", section "AsyncSystem and ITaskProcessor Implementation": https://cesium.com/learn/cesium-native/ref-doc/async-system.html (source `doc/topics/async-system.md`). Read 2026-12-04.
- **S11.** `CesiumGltf`: `generated/include/CesiumGltf/ModelSpec.h` ("This file was generated by generate-classes"), `include/CesiumGltf/Model.h`, the generated `ExtensionModelExtStructuralMetadata.h`, `PropertyTable.h`, `ExtensionExtMeshFeatures.h`, `FeatureId.h`, and the views in `include/CesiumGltf/` (`PropertyTableView.h` and others); `doc/topics/developer-setup.md` (line 145, generated from the standards' JSON schemas): https://github.com/CesiumGS/cesium-native/tree/main/CesiumGltf. Read 2026-12-04.
- **S12.** A search of Cesium Native for a styling language (`grep -rn -iE "Cesium3DTileStyle|TileStyle|StyleExpression|styling language|declarative styl"` over headers, sources and Markdown, and file names containing "styl"): none found; only `CesiumVectorData/include/CesiumVectorData/VectorStyle.h`, `CesiumVectorOverlays/include/CesiumVectorOverlays/VectorStylingProvider.h`, and the `BENTLEY_materials_line_style` and `point_style` extension classes. Read 2026-12-04.
- **S13.** A search of Cesium Native for `extern "C"` over headers and sources: none found. Read 2026-12-04.
- **S14.** Cesium Native's WebAssembly build: `CMakeLists.txt` (lines 8 to 9, `CESIUM_TARGET_WASM`; line 37, `CESIUM_WASM64`; lines 44 to 46, curl off; lines 74 to 82, the `wasm32-emscripten-cesium` and `wasm64-emscripten-cesium` triplets with multithreading); `cmake/compiler.cmake` (lines 7 to 12: `-pthread`, `-sPROXY_TO_PTHREAD`, `-sPTHREAD_POOL_SIZE=4`); `.github/workflows/build.yml` (lines 224 to 285, `EmscriptenBuild`); CHANGES.md, v0.54.0 (2025-11-17), "Cesium Native can now be built with Emscripten": https://github.com/CesiumGS/cesium-native. Read 2026-12-04.
- **S15.** Cesium Native README, "Backward Compatibility" (lines 114 to 121); `doc/topics/release-process.md`, "Release" (lines 18 to 41) and "Release Schedule" (lines 44 to 69); CHANGES.md's release headings (v0.64.0 2026-09-01 to v0.67.0 2026-12-01): https://github.com/CesiumGS/cesium-native/blob/main/doc/topics/release-process.md. Read 2026-12-04.
- **S16.** Cesium for Unreal: `.gitmodules` (`extern/cesium-native`); `extern/CMakeLists.txt` (line 135, `add_subdirectory(cesium-native)`; lines 63 to 64, the install to `Source/ThirdParty`); `Source/CesiumRuntime/CesiumRuntime.Build.cs` (lines 27 to 78, `PublicAdditionalLibraries`): https://github.com/CesiumGS/cesium-unreal. Read 2026-12-04.
- **S17.** Cesium for Unreal: `Source/CesiumRuntime/Private/UnrealPrepareRendererResources.h` and `Source/CesiumRuntime/Public/UnrealTaskProcessor.h`: https://github.com/CesiumGS/cesium-unreal/tree/main/Source/CesiumRuntime. Read 2026-12-04.
- **S18.** Cesium for Unreal: `Content/Materials` (base materials, `Layers/ML_CesiumGltf`, `Blends/MLB_DitherFade`, feature-ID material functions), `Shaders/Private/*.usf`; `Source/CesiumRuntime/Public/CesiumFeaturesMetadataComponent.h` (lines 15 to 60); `Source/CesiumRuntime/Private/CesiumEncodedMetadataUtility.h`: https://github.com/CesiumGS/cesium-unreal/tree/main/Content/Materials. Read 2026-12-04.
- **S19.** Cesium for Unreal: `Source/CesiumRuntime/Public/Cesium3DTilesStyle.h` (`FCesium3DTilesStyle`, `ICesium3DTilesStylingProvider::EvaluateStyle`); CHANGES.md, v2.30.0 (2026-10-01), styling features with Blueprints: https://github.com/CesiumGS/cesium-unreal/blob/main/Source/CesiumRuntime/Public/Cesium3DTilesStyle.h. Read 2026-12-04.
- **S20.** Cesium for Unreal: `CesiumForUnreal.uplugin` (line 18, `SupportedTargetPlatforms`); README, "Older versions of Unreal Engine" (the three most recent versions): https://github.com/CesiumGS/cesium-unreal/blob/main/README.md. Read 2026-12-04.
- **S21.** Epic Games, "Custom Material Expressions in Unreal Engine", introduction and "Using the Custom Material Expression": https://dev.epicgames.com/documentation/en-us/unreal-engine/custom-material-expressions-in-unreal-engine. Read 2026-12-04.
- **S22.** Cesium for Unity: `.gitmodules` (`native~/extern/cesium-native`); `native~/CMakeLists.txt` (line 145, `add_subdirectory(extern/cesium-native)`; line 36, static libraries built into shared libraries): https://github.com/CesiumGS/cesium-unity. Read 2026-12-04.
- **S23.** Cesium for Unity: `Documentation~/developer-setup.md`, "Reinterop"; `Reinterop~/README.md` (lines 3 and 16): https://github.com/CesiumGS/cesium-unity/blob/main/Reinterop~/README.md. Read 2026-12-04.
- **S24.** Cesium for Unity: `native~/src/Runtime/UnityPrepareRendererResources.h` and `native~/src/Runtime/UnityTaskProcessor.h`: https://github.com/CesiumGS/cesium-unity/tree/main/native~/src/Runtime. Read 2026-12-04.
- **S25.** Cesium for Unity: `Source/Runtime/Resources/` (`CesiumDefaultTilesetShader.shadergraph` with URP and HDRP targets, `CesiumUnlitTilesetShader.shadergraph`, `CesiumPointCloudShadingShader.shader`); `package.json` (Unity 2022.3, Shader Graph 12.1.6); CHANGES.md (metadata types in C#): https://github.com/CesiumGS/cesium-unity/tree/main/Source/Runtime/Resources. Read 2026-12-04.
- **S26.** Cesium for Unity: `Documentation~/supported-platforms.md`, the platform list and "Web": https://github.com/CesiumGS/cesium-unity/blob/main/Documentation~/supported-platforms.md. Read 2026-12-04.
- **S27.** Unity, Shader Graph 17.0 manual, "Custom Function Node", introduction and "Set up a Custom Function node": https://docs.unity3d.com/Packages/com.unity.shadergraph@17.0/manual/Custom-Function-Node.html. Read 2026-12-04.
- **S28.** Cesium for Omniverse: `.gitmodules`; `extern/CMakeLists.txt` (line 8); `CMakeLists.txt` (CMake 3.22, C++20); `cmake/Macros.cmake` (pybind11); `src/core/include/cesium/omniverse/SubsystemPrepareRendererResources.h` and `TaskProcessor.h`; `docs/developer-setup/README.md`, "Prerequisites" (Linux or Windows): https://github.com/CesiumGS/cesium-omniverse. Read 2026-12-04.
- **S29.** Cesium for Omniverse: `exts/cesium.omniverse/mdl/cesium.mdl` (`mdl 1.8`; `cesium_material`, `cesium_feature_id_int`, `cesium_property_float` and others); CHANGES.md, v0.31.0 (2026-12-01): https://github.com/CesiumGS/cesium-omniverse/blob/main/exts/cesium.omniverse/mdl/cesium.mdl. Read 2026-12-04.
- **S30.** NVIDIA Omniverse, "Omniverse Materials": https://docs.omniverse.nvidia.com/materials-and-rendering/latest/materials.html. Read 2026-12-04.
- **S31.** Cesium Native pull requests: #1212 "Build cesium-native for WebAssembly using Emscripten" (closed, not merged; motivated by "a lot of requests for WebGL support in Unity"), https://github.com/CesiumGS/cesium-native/pull/1212; #1267 "Add support for building cesium-native with Unity Web" (merged), https://github.com/CesiumGS/cesium-native/pull/1267; #1279 "More build system improvements to support Cesium for Unity on the web" (merged), https://github.com/CesiumGS/cesium-native/pull/1279. Read 2026-12-04.
- **S32.** Corrosion README, introduction, the version table (v0.6 needs CMake 3.22 or newer; v0.5, critical backports only, needs 3.15) and "Sample Usage with FetchContent": https://github.com/corrosion-rs/corrosion/blob/master/README.md. Read 2026-12-04.
- **S33.** cbindgen README (line 12): https://github.com/mozilla/cbindgen/blob/main/README.md. Read 2026-12-04.
- **S34.** cxx README (lines 9 to 11 and 27; the Rust side can be safe, "100% of C++ code is unsafe"): https://github.com/dtolnay/cxx/blob/master/README.md. Read 2026-12-04.
- **S35.** naga README, "Supported end-points" (lines 12 to 32: WGSL and SPIR-V in, primary; SPIR-V, Metal and HLSL out, primary, HLSL "Shader Model 5.0+"; WGSL and GLSL out, secondary; no MDL): https://github.com/gfx-rs/wgpu/blob/trunk/naga/README.md. Read 2026-12-04.
- **S36.** wgpu README (line 8, and "Supported Platforms", lines 66 to 79): https://github.com/gfx-rs/wgpu/blob/trunk/README.md. Read 2026-12-04.
- **S37.** wgpu-native README (lines 5 to 6): https://github.com/gfx-rs/wgpu-native/blob/trunk/README.md. Read 2026-12-04.
- **S38.** Deno, `ext/webgpu/README.md` (lines 3 to 7, built on wgpu): https://github.com/denoland/deno/blob/main/ext/webgpu/README.md. Read 2026-12-04.
- **S39.** node-webgpu README (lines 1 to 12, Dawn for Node, the `webgpu` package): https://github.com/dawn-gpu/node-webgpu/blob/main/README.md. Read 2026-12-04.
- **S40.** Dawn README, on WebGPU's shading language and the implementation translating WGSL: https://github.com/google/dawn/blob/main/README.md. Read 2026-12-04.

## 12. Not decided here

The owner's scope fence. This note proposes; it settles none of these:

- **How cesium-runtime and Cesium Native relate** (c2, section 9.1), **how the integrations consume it and where our native viewer sits** (c3, section 9.2), and **how they build and release together** (c4, section 9.3).
- **Which parts of tile selection and payload decoding move into the runtime for 2.0** (CS-1649). Step 3 of option E waits on it.
- **The declarative styling language** (CS-1672). This note says only that it crosses the native interface.
- **The C interface's names and exact signatures.** Section 5.2 is a sketch.
- **Shader trust for fetched content** (CS-1587), and host custom shaders (CS-1460): unchanged.
- **Anything about markets, customers or release dates.** The note is architecture only.
- **The handbook.** No tab changes until the owner agrees.
