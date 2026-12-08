# Moving cesium-runtime into its own repository: where everything is

A hand-over note for the agent that builds the `cesium-runtime` repository. It says where the runtime's code, designs, decisions, tests and open work live on Cesium 2.0's main branch, `cesium-2.0-webgpu-poc`. It also says what moves, what stays in 2.0, and what 2.0 changes afterward. Written 2026-12-07 at main `e35928f96d`. CS-2008 checks the file lists below against a real copy of the folder, and corrects them.

## The decisions that set this up

Read these items first. Each one records the owner's answer in its own words.

- **CS-1129** (answer A): the shared styling runtime is Rust, compiled to WebAssembly, in a workspace of separate crates.
- **CS-1779** (answered 2026-12-04):
  - Interface: a C interface plus a cbindgen header, over the same job types and plain-data payloads as the WebAssembly module.
  - Versions: separate, exact pins. The C interface, the payload formats and the styling languages each carry their own version. A minor version only adds. An unknown version is refused by name. 2.0 pins one exact runtime release until 1.0.
  - Where it lives: its own `cesium-runtime` repository, before any outside project links a release. Until then it stays at `cesium-runtime/` in 2.0's repository.
- **CS-1434** (answer A): how the private style tree, the front ends and the runtime are laid out as crates.
- **CS-1457**: how cesium-runtime and Cesium Native fit together.
- **CS-1777** and **CS-1778**: Native's and the plugins' changes are a parallel project, not this repository's.
- **CS-1792**: security reviews before a third-party crate goes in. Readers of untrusted input use reviewed, widely used crates and run sandboxed.
- **CS-1897** to **CS-1901** (answered 2026-12-06): the text jobs (CS-1326) merge only after CS-2004's size measurements, and cargo deny is planned (CS-2005).
- The API, job types, payloads and C exports are pre-release. They change freely until the owner stabilizes a release, so none of them is a one-way door yet.

## The code: `cesium-runtime/`

The folder is self-contained: nothing in it reads a file outside it. Its `README.md` is the map. It covers every crate, the layering between crates, the five pinned third-party crates and tools with their licenses, the shader module's trust rule (trusted engine and host shaders only), and the C interface.

- `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`: the workspace and its pinned toolchain.
- `crates/`: math, frames, time-channel, decoded-tile, source, tiler, style-tree, the four front ends (three are empty), shader, styling, tiles (the 3D Tiles decoder), wasm (the module) and c (the C interface). Several crates have a README that is the text of their format: decoded-tile, time-channel, tiles, and styling's stage catalog.
- `wasm/`: the built package for browsers, `@cesium/runtime-wasm` (private). It holds the module, the shader module, the job types for a worker pool and the decoded tile's reader.
- `c/`: the generated header `cesium_runtime.h` (committed) and the C test program `test/jobs.c`.
- `reviews/`: the security reviews of third-party crates, `wgpu-31.md` and `source-readers.md`.
- `tools/cbindgen/`: the header generator, pinned, with its own `Cargo.lock`, outside the workspace. cbindgen is MPL-2.0. That's allowed only because it is a build tool that generates a file: none of its code ships.
- `scripts/`: `build.mjs`, `build-shader.mjs`, `header.mjs` (each with `--check`), `ctest.mjs` and `math-vectors.mjs`.
- `target/` is build output. Don't copy it.

The folder has about 21 commits, all squashed replays of reviewed branches. Its history starts at `071780b4a3` (CS-1324, 2026-11-27). `git log -- cesium-runtime` lists them. Each commit's message names its work item.

## The designs

These are in `docs/design/` on the same branch. The first group is about the runtime itself and belongs in the new repository. The second is 2.0's side of the boundary: read it for context, and leave it in 2.0.

Runtime designs:

- `styling-runtime.md`: the shared styling runtime (2026-11-23), the starting design.
- `wgsl-input.md`: WGSL in, Slang for authoring, and a private lowering inside cesium-runtime. Sections 4.3 and 6 give the crate layering.
- `styling-pipeline.md`: front ends to one program, stages fed each tick, and the runtime's own GPU executor on a shared device.
- `renderer-agnostic-output.md`: the runtime's output stays renderer-agnostic, with the CPU as the fallback.
- `tile-pipeline-in-cesium-runtime.md`: tile selection and content decoding move into the runtime. Covers the seam, threads and memory.
- `outside-sources-in-cesium-runtime.md`: client-side readers of vector sources and documents into 3D Tiles, and of imagery and terrain services.
- `frames-graph-in-cesium-runtime.md`: the reference-frame and transform graph, with the measured crossing cost.
- `cesium-runtime-shared-math.md`: what the runtime shares across viewers, math first.
- `cesium-runtime-and-cesium-native.md`: the boundary with Cesium Native, the native interface, the integrations and the build.
- `application-curvilinear-functions.md`: KHR_interactivity graphs as application curvilinear functions in the runtime.
- `arrow-and-geoarrow-for-runtime-payloads.md`: Arrow and GeoArrow for column payloads. The owner chose no rule binding payloads to Arrow, and an Arrow export only when a host asks (CS-1941).
- `core-ir.md`, `styling-and-a-shared-ir.md`, `styling-language.md`, `color-in-the-styling-language.md`: the earlier research and the owner's brainstorms behind the style tree and the styling languages.

2.0's side of the boundary:

- `content-source-seam.md`, `vector-seam.md`, `vector-drawing.md`, `shaders.md`, `placement-graph.md`, `conditional-content-and-motion.md`, `evidence-suite.md`, `repository-build-and-release.md`, `layers-engine-renderer-backend.md`, `reference-data.md`.

The handbook describes the runtime to outside readers in `handbook/src/tabs/architecture.tsx`, `scene.tsx` and `shading.tsx`. Those tabs stay in 2.0.

## The open work

Work items are files in `work/items/`, in human-in-the-lead's format.

- The runtime's project is **CS-1648**, "cesium-runtime: the Rust runtime in WebAssembly for styling, vector preparation, tile selection and decoding, shared with Cesium Native". Its open items are under `project: CS-1648`. Run `npx hitld work query --ready` for the ready ones.
- Other projects' items also touch the runtime. Search `work/items` for `cesium-runtime`. Examples: CS-1325 (the private tree's loops), CS-1326 to CS-1328 (text shaping and label collision as runtime jobs), CS-1170 (the MapLibre front end), CS-1644 (the 1.x styling front end), CS-1451 (Z3 proofs), CS-1452 (fuzzing) and CS-1558 (the decode cache).

By area, the runtime's own items are:

- **Tile pipeline:** CS-1662, CS-1842 to CS-1849.
- **Source readers:** CS-1799 to CS-1803, CS-1806 to CS-1809.
- **Styling:** CS-1908, CS-1910, CS-1911, CS-1914 to CS-1916.
- **Frames and math:** CS-1826 to CS-1828, CS-1929, CS-1930, CS-1932, CS-1946, CS-1955, CS-1956, CS-1973 to CS-1975, CS-1979.
- **Repository hygiene:** CS-1957 (rustfmt and clippy), CS-1958 (third-party notices), CS-2000 (hostile-kernel tests on wasm32), CS-2003 (README lists), CS-2005 (cargo deny) and CS-2006 (split debug symbols).
- **Native:** CS-1815 (the C test on Windows) and CS-2002 (C exports for the feature table).

Items stay in this repository's tracker. Moving them to the new repository's tracker is the owner's call when that repository is created.

In flight on 2026-12-07:

- **CS-2004**, the module's size and what cuts it, on branch `hitld/CS-2004-module-size`. It covers wasm-opt on both modules, opt-level s or z, overflow checks in release, simd128, and one compile per pool.
- **CS-1326**, the text jobs. They merge with CS-2004 on the owner's answers of 2026-12-07:
  - one module with every script's shaping;
  - no wasm-opt, because it made the compressed download bigger;
  - opt-level "s";
  - `DecoderContext.wasmModule` accepted, with the name to be looked at again in the API review.
- **CS-2008**, this note's check.

## The files outside the folder

The runtime's code doesn't depend on 2.0. But 2.0's repository has files that build, test, measure or load the runtime. These lists are from a search for `cesium-runtime` outside the folder. CS-2008 confirms them.

**Move with the runtime.** These test the runtime alone:

- `test/runtimeLayering.test.ts`: no crate depends upward. It reads each crate's `Cargo.toml`.
- The runtime job in `.github/workflows/ci.yml`. It installs the pinned toolchain with rustup and runs the workspace's tests and `--check` scripts. It becomes the new repository's CI.

**Both sides.** These test the runtime through 2.0's worker pool, or check 2.0 against the runtime's vector records. 2.0 keeps them, retargeted to the pinned release (CS-2009). The new repository may want its own versions of the parts that test the runtime alone.

- `test/runtimeSourceFramework.test.ts`, `test/runtimeSourceReaders.test.ts`, `test/runtimeTimeChannel.test.ts`, `test/runtimeTimeChannelRecord.test.ts`, `test/stylingRuntime.test.ts`, `test/shaderModule.test.ts` with `test/shaderModule.ts`, `test/tileTable.test.ts`, `test/tileTableWorker.test.ts`, `test/runtimeTilesets.ts`.
- The record checks: `test/runtimeMathRecord.test.ts`, `test/runtimeTimeRecord.test.ts`, `test/runtimeEphemerisRecord.test.ts`, `test/data/runtimeEphemeris.test.ts`, and `test/evidence/` (`record.ts`, `runtimeRecord.test.ts`, `claimChecks.ts`).
- The Lab pages, which Dyno runs from 2.0: `bench/stylingRuntime.ts`, `bench/tilesetDecode.ts`, `bench/runtimeTree.ts`, `bench/framesCrossing.ts`, `bench/framesCrossingWasm.ts`, `bench/arrowCrossing.ts`, `bench/largeScene.ts`, `bench/largeSceneCpu.ts`, `bench/irGlsl.ts`.

**Stay in 2.0 and change at the switch (CS-2009):**

- 2.0's binding: `packages/core/src/io/stylingRuntime.ts`, `packages/core/src/io/tilesetDecode.ts`, `packages/core/src/streaming/tileTable.ts`, `packages/core/src/streaming/tilesetLoad.ts`, `packages/core/src/ir/nagaVertex.ts`.
- The boundary checks: `test/runtimeWorkspace.test.ts`, and `test/importBoundary.test.ts`'s `BUNDLED_ASSETS`.
- The workspace wiring: `package.json`'s `runtime`, `runtime:check`, `runtime:c` and `runtime:math` scripts and its `cesium-runtime/wasm` entry, plus `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `eslint.config.js`, `scripts/build/`, `scripts/checkBundle.mjs`, `test/affected.ts`, `lab/pages.ts`, `bench/suite/commands/lab.mjs` and `bench/suite/firstPixel.mjs`.
- The registry fragments under `test/registry/` that name runtime files.

**Reference only.** These are earlier spikes and stay where they are: `spikes/tile-decode/`, `spikes/image-decode/`, `spikes/shader-route/`, `spikes/core-ir/naga-crate/`, `spikes/native-webgpu/`. The tile-decode spike's reader informed the source readers.

## Rules that carry over

These come from 2.0's `AGENTS.md`. They apply to the runtime wherever it lives.

- **No MPL-licensed code** in what ships, links or is vendored. Build tools that only generate files, such as cbindgen, may be MPL. Check every new dependency's license before it lands, and review a crate before it goes in (`reviews/`). Pin every third-party crate to one exact version.
- **Readers of untrusted input** use reviewed, widely used crates and run sandboxed. Bound every input. The shader module accepts trusted engine and host shaders only.
- **GPU safety**, for the executor's kernels: bound every shader loop by a constant, never by a count read from a buffer, and clamp every buffer index.
- **No tokens** in code, logs, URLs, tests or builds.
- **Wording:** American English. Plain, short sentences. Name units and datums. Keep precision and accuracy distinct. No time estimates: plans go by milestones and dependencies.
- **Design briefs** say what they don't decide, and which item owns each part.
- **Measurements** run as Dyno runs in 2.0's repository, against the pinned release, and cite run IDs. Scripts are for quick probes only.

## What the owner decides at the move

These are open on purpose. Don't decide them in code:

- The new repository's license and visibility.
- Whether to carry the folder's history (for example with `git filter-repo --subdirectory-filter cesium-runtime`) or start fresh.
- How a release is delivered to 2.0 (CS-2009).
- Whether the work items move to a tracker of the new repository's own.
