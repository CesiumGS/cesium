# Moving cesium-runtime into its own repository: where everything is

A hand-over note for the agent that builds the `cesium-runtime` repository. It says where the runtime's code, designs, decisions, tests and open work live on Cesium 2.0's main branch, `cesium-2.0-webgpu-poc`. It also says what moves, what stays in 2.0, and what 2.0 changes afterward. Written 2026-12-07 at main `e35928f96d`. CS-2008 checked the file lists below against a copy of the folder alone, outside any repository, on 2026-12-07, and corrected them ("What a copy of the folder alone needs" has its results).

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

The folder is self-contained: a copy of it alone builds and passes every check it has (CS-2008). The one file it can read outside itself is optional: the frames crate's `store_kernels` test reads NAIF's kernels from a data store when `FRAMES_DATA` is set (see the gaps below). Its `README.md` is the map. It covers every crate, the layering between crates, the five pinned third-party crates and tools with their licenses, the shader module's trust rule (trusted engine and host shaders only), and the C interface.

- `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`: the workspace and its pinned toolchain.
- `crates/`: math, frames, time-channel, decoded-tile, source, tiler, style-tree, the four front ends (three are empty), shader, styling, tiles (the 3D Tiles decoder), wasm (the module) and c (the C interface). Several crates have a README that is the text of their format: decoded-tile, time-channel, tiles, and styling's stage catalog.
- `wasm/`: the built package for browsers, `@cesium/runtime-wasm` (private). It holds the module, the shader module, the job types for a worker pool and the decoded tile's reader.
- `c/`: the generated header `cesium_runtime.h` (committed) and the C test program `test/jobs.c`.
- `reviews/`: the security reviews of third-party crates, `wgpu-31.md` and `source-readers.md`.
- `tools/cbindgen/`: the header generator, pinned, with its own `Cargo.lock`, outside the workspace. cbindgen is MPL-2.0. That's allowed only because it is a build tool that generates a file: none of its code ships.
- `scripts/`: `build.mjs`, `build-shader.mjs`, `header.mjs` (each with `--check`), `ctest.mjs`, `math-vectors.mjs`, `math-cross-build.mjs` and `layering.mjs` (the crates' layers, moved in from 2.0's `test/runtimeLayering.test.ts` by CS-2008). Each runs in the folder with plain Node and needs no package installed. The folder's `README.md` lists the commands.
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
- `frames-time-crs-runtime-api.md` (CS-2012): frames, time, CRS and core's non-rendering math as the runtime binding's surface, which 2.0, 1.x and hosts call directly; the host data seam, with PROJ and other providers outside the runtime; and what stays in 2.0 as engine glue.
  What lands in the runtime from its answers (the owner, 2026-12-07):
  - **The data seam:** the host's providers supply CRS definitions, resolved operations, grid files and reference-frame data; the runtime binds them by hash, refuses what it wasn't given by name, and does no I/O.
  - **The EOP file:** leap seconds and the IAU 2006/2000A series stay embedded; the EOP table is a release-pinned file served through the seam, known by hash (decision 12.1).
  - **The PROJ provider:** an optional package in this repository, beside the bindings, its default grid source Cesium's fork of OSGeo's PROJ-data, pinned by its catalog's SHA-256 (decision 12.3).
  - **2.0's packages:** `@cesium/frames`, `@cesium/time` and `@cesium/crs` stay as thin re-exports of the binding (decision 12.4).
  - **Warps:** an operation with no GPU form is refused for warped drawing, by name, pointing to application curvilinear functions (decision 12.5).
  - **Grid decoding:** the runtime decodes grid files through reviewed crates, sharing CS-1807's TIFF reader, as a sandboxed job (decision 12.6).
- `cesium-runtime-shared-math.md`: what the runtime shares across viewers, math first.
- `cesium-runtime-and-cesium-native.md`: the boundary with Cesium Native, the native interface, the integrations and the build.
- `application-curvilinear-functions.md`: KHR_interactivity graphs as application curvilinear functions in the runtime.
- `arrow-and-geoarrow-for-runtime-payloads.md`: Arrow and GeoArrow for column payloads. The owner chose no rule binding payloads to Arrow, and an Arrow export only when a host asks (CS-1941).
- `core-ir.md`, `styling-and-a-shared-ir.md`, `styling-language.md`, `color-in-the-styling-language.md`: the earlier research and the owner's brainstorms behind the style tree and the styling languages.
- `cesium-runtime-language-bindings.md` (CS-2013): the bindings the new repository ships so no consumer writes its own (JavaScript and TypeScript over WebAssembly, C, C++, Rust, C#): how each is made, tested against one corpus, versioned and packaged, and WebAssembly's loading, modules, memory and traps. Its build items include the JavaScript tests this note's gaps ask for.
  What lands in the new repository from its answers (the owner, 2026-12-07):
  - **How the bindings are made:** one C interface for every target, wasm32 included, with every job type in it; each language has a thin low layer, generated or checked against the header, and a hand-written idiomatic layer (decision 15.1).
  - **Per-tick calls by mode:** a page-mode engine's per-tick calls need `'wasm-unsafe-eval'` on the page; a page that refuses WebAssembly is refused by name and uses worker mode once it lands (CS-110) (decision 15.2).
  - **One module now:** the binding loads by area, so a later split changes no caller; a split comes back to the owner with measured numbers (decision 15.3).
  - **Names:** `@cesium/runtime` (npm), `cesium-runtime` (crates.io), `Cesium.Runtime` (NuGet) and `cesium-runtime-<version>-<target>` (C archives), each registry checked first; nothing publishes until the owner opens the registries (decision 15.4).
  - **Rust:** a git dependency on the release's tag until 1.0, then crates.io (decision 15.5).
  - **Versions:** every binding released together at one version (decision 15.6).
  - **C#:** .NET Standard 2.1 with `DllImport` over blittable signatures; Native AOT tried, with a .NET 8 target added if that fails (decision 15.7).
  - **The globe-only rule, amended:** small fixed tables (the IAU 2006/2000A series) may sit inside the one module a globe-only Viewer loads; the rule stays strict for the JavaScript bundle, the EOP parser and the ephemerides. The owner: "(a) Allow small tables (Recommended)" (section 13, R4).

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
- **CS-2008**, this note's check: done, in the change that corrected this note.

## The files outside the folder

The runtime's code doesn't depend on 2.0. But 2.0's repository has files that build, test, measure or load the runtime. CS-2008 listed them from a search for `cesium-runtime`, `@cesium/runtime-wasm`, `cesium_runtime` and `cesium_shader` outside the folder, and read what each one does with the runtime.

**Moved into the folder (CS-2008):**

- The crates' layering check: its table and rule are `cesium-runtime/scripts/layering.mjs`, which also checks that it finds planted violations. `test/runtimeLayering.test.ts` runs it in 2.0's suite until the move, and goes at the switch.

**Move with the runtime.** These test the runtime alone, and the new repository needs them, or its own version of them:

- `test/shaderModule.test.ts`: the shader module's behavior, its size record, and naga's one pin. It imports only the runtime's `wasm/cesium_shader.js` and reads only the folder's files. It is written for Vitest, so it moves with a JavaScript test runner (see the gaps below). Its helper `test/shaderModule.ts` stays in 2.0 too: 2.0's IR tests validate WGSL through it.
- The runtime half of `test/fetchSeam.test.ts`: its `WORKER_MODULES` scan checks that `wasm/cesium_runtime_jobs.js` fetches only through the job context's `fetch`. The new repository needs its own scan; 2.0 keeps the rest of the test.
- The runtime job in `.github/workflows/ci.yml`, as the new repository's CI. Its steps are listed below. This repository's CI doesn't change here.

**Both sides.** These test the runtime through 2.0's worker pool, or check 2.0 against the runtime's vector records. 2.0 keeps them, retargeted to the pinned release (CS-2009). The new repository has no test of its JavaScript job types or the decoded tile's reader without them, so it needs its own versions of the parts that test the runtime alone (see the gaps below).

- Through 2.0's `WorkerPool`: `test/runtimeSourceFramework.test.ts`, `test/runtimeSourceReaders.test.ts`, `test/runtimeTimeChannel.test.ts`, `test/stylingRuntime.test.ts`, `test/tileTableWorker.test.ts` with its fake module `test/fixtures/sources/runtimeMemoryThread.mjs`.
- 2.0's tile table against the runtime's: `test/tileTable.test.ts` and its helper `test/runtimeTilesets.ts`.
- The record checks, which check 2.0's TypeScript (and 1.x, through `cesium-oracle`) against the runtime's records: `test/runtimeMathRecord.test.ts`, `test/runtimeTimeRecord.test.ts`, `test/runtimeEphemerisRecord.test.ts`, `test/runtimeTimeChannelRecord.test.ts`, `test/data/runtimeEphemeris.test.ts` (it also runs the frames crate's `ephemeris_probe` example with cargo, in the folder), and `test/evidence/` (`record.ts`, `measure.ts`, `claimChecks.ts`, `runtimeRecord.test.ts`, `README.md`).
- The style tree's readback fixture in 2.0's tests: `test/largeScene.test.ts`.
- The Lab pages, which Dyno runs from 2.0: `bench/stylingRuntime.ts`, `bench/tilesetDecode.ts`, `bench/runtimeTree.ts` with `bench/runtimeTree.html`, `bench/framesCrossing.ts` with `bench/framesCrossing.html` and `bench/framesCrossingWasm.ts`, `bench/arrowCrossing.ts` with `bench/arrowCrossing.html`, `bench/largeScene.ts`, `bench/largeSceneCpu.ts`, `bench/irGlsl.ts`.

**What 2.0 reads from the folder beyond the package.** The package (`wasm/package.json`'s `files`) holds the two modules, the job types, the tile reader and the shader module's loader. These reads are of other files in the folder, so a release that carries only the package doesn't serve them. How 2.0 gets them after the move is CS-2009's to decide:

- The vector records: `crates/math/vectors/geodetic.txt`, `crates/frames/vectors/time.txt`, `crates/frames/vectors/ephemeris.txt` and `crates/time-channel/vectors/time-channel.txt`, read by the record checks and `test/evidence/record.ts`.
- The source readers' recorded fixtures, `crates/source/fixtures/`, read by `test/runtimeSourceReaders.test.ts`.
- The style tree's readback fixture, `crates/style-tree/readback/cases.json` and `largeScene.json`, read by `bench/runtimeTree.ts`, `bench/largeScene.ts` and `test/largeScene.test.ts`.
- Build output: the math crate's bench examples, `target/wasm32-unknown-unknown/release/examples/crossing_wasm.wasm` and `arrow_crossing_wasm.wasm`, which `bench/framesCrossingWasm.ts` and `bench/arrowCrossing.ts` load after a cargo build in the folder.
- Manifests: `Cargo.toml` (`test/stylingRuntime.test.ts` checks the package's version against it) and `crates/*/Cargo.toml` (`test/shaderModule.test.ts`, `test/runtimeWorkspace.test.ts`).
- A cargo run: `test/data/runtimeEphemeris.test.ts` runs `cargo run --example ephemeris_probe` in the folder with the pinned toolchain.

**Stay in 2.0 and change at the switch (CS-2009):**

- 2.0's binding: `packages/core/src/io/stylingRuntime.ts`, `packages/core/src/io/tilesetDecode.ts`, `packages/core/src/streaming/tileTable.ts`, `packages/core/src/streaming/tilesetLoad.ts`, `packages/core/src/ir/nagaVertex.ts`, and `packages/core/package.json`'s `@cesium/runtime-wasm` pin.
- The workspace wiring: `package.json`'s `runtime`, `runtime:check`, `runtime:c` and `runtime:math` scripts and its `cesium-runtime/wasm` workspace entry, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.changeset/config.json`'s `ignore` entry (and `test/release.test.ts`, which reads the package's name for it), `eslint.config.js`'s two blocks for the folder, `.prettierignore`'s two lines, `scripts/build/pack.mjs` (with `test/packedChecks.test.ts`), `scripts/checkBundle.mjs`, `test/affected.ts`'s path pattern, `lab/pages.ts`, `bench/suite/commands/lab.mjs`, and `bench/suite/firstPixel.mjs` with `firstPixel.d.mts`.
- Tests that only name the runtime's files, with fakes: `test/dynoFirstPixel.test.ts`, `test/occtGuard.test.ts`.
- The registry fragments under `test/registry/` that name runtime files: `affected/inputs/CS-57.ts`, `CS-597.ts`, `CS-1435.ts`, `CS-1437.ts`, `CS-1480.ts`, `CS-1795.ts`, `CS-1798.ts`, `CS-1804.ts`, `CS-1825.ts`, `CS-1927.ts` and `CS-1928.ts`, `affected/scans/CS-1480.ts`, and `evidence/claims/CS-597.ts`.
- Prose that describes the folder: `README.md`, `AGENTS.md` (the pre-release rule), the handbook's tabs, and the designs and plans above.

**What 2.0 replaces at the switch (CS-2009).** These exist only because the runtime sits inside 2.0's repository:

- `test/runtimeWorkspace.test.ts`. Its 2.0 half (nothing under `packages/` reaches into the folder, and the package is used only by its exports) becomes an ordinary dependency on the pinned release. Its runtime half (nothing in the folder reaches outside it) is what the new repository's CI shows by building from its own checkout, as CS-2008's copy did.
- `test/importBoundary.test.ts`'s `BUNDLED_ASSETS` exception, for `@cesium/core`'s `?url` imports of the package's two built files.
- The `runtime` job in `.github/workflows/ci.yml`, and the root `runtime*` scripts: the new repository runs the checks, and 2.0 takes a built release.

**Reference only.** These are earlier spikes and stay where they are: `spikes/tile-decode/`, `spikes/image-decode/`, `spikes/shader-route/`, `spikes/core-ir/naga-crate/`, `spikes/native-webgpu/`, and the spike pages `spikes/tileDecode.ts` and `spikes/imageDecode.ts`. The tile-decode spike's reader informed the source readers.

## What a copy of the folder alone needs

CS-2008 copied `cesium-runtime/` from main at `7cd96d108a` (a plain copy, `target/` left out) into a scratch folder outside any git repository, and ran every check in it with nothing around it, on macOS (Apple silicon) with the pinned toolchain (Rust 1.100.0) and Node 24.19.0. Nothing was downloaded: cargo ran `--offline --locked` from the crates already fetched.

| Check | Result |
| ----- | ------ |
| `cargo test --workspace --offline --locked` | passed: 282 tests in 52 test binaries |
| `node scripts/build.mjs --check` | passed: the committed module is what the sources build to, byte for byte, from another path |
| `node scripts/build-shader.mjs --check` | passed: the shader module and its size record match |
| `node scripts/header.mjs --check` | passed |
| `cargo build --release -p cesium-shader --bin cesium-shader-cli`, then `cesium-shader-cli glsl vertex vs crates/shader/tests/fixtures/sample.wgsl` | passed |
| `node scripts/math-vectors.mjs` | passed: WebAssembly agrees with every record bit for bit |
| `node scripts/math-cross-build.mjs` | passed: four builds agree bit for bit (native arm64, x86_64 under Rosetta with and without SSE4.1, wasm32); AVX and FMA not exercised, as on any Mac |
| `node scripts/ctest.mjs` | failed to link on this machine, the same way on main's own folder and for a one-line C program: the default macOS SDK (27.2) is newer than Xcode's linker (`unknown architecture arm64e.x1`). With `SDKROOT` set to the 26.5 SDK it passed. An environment gap, not the runtime's |
| `FRAMES_DATA=1 cargo test -p cesium-frames --test store_kernels` | passed, reading the kernels from 2.0's data store |
| `node scripts/layering.mjs` | passed (added by CS-2008) |

Gaps CS-2008 fixed inside the folder:

- The layering check lived only in 2.0's `test/`: now `scripts/layering.mjs`.
- The scripts' failure messages and the folder's `README.md` named 2.0's root `npm run runtime*` scripts, which a copy doesn't have. They now name the folder's own commands, and the README says which Node the scripts need.

Gaps that can't be fixed inside the folder, and why:

- **A JavaScript test runner.** The tests of the package's JavaScript (the job types, the decoded tile's reader, the shader module's loader) are all in 2.0's Vitest suite, and most run through 2.0's `WorkerPool`. The new repository needs its own tests of them, on a minimal worker harness of its own, and a runner: Node's own `node:test` needs no install; Vitest is a new dependency. Writing them is new work, and the runner is the new repository's choice.
- **Lint, format and type checks for the JavaScript and Markdown.** eslint (with `globals` for Node in `scripts/` and for browsers and workers in `wasm/`), prettier and markdownlint run from 2.0's root configs and devDependencies, and the package's `.d.ts` files are type-checked only where 2.0 imports them. A config inside the folder would also be picked up by 2.0's tools, and the dependencies are new ones, so they belong to the new repository's first commit.
- **The frames data store.** `store_kernels` and 2.0's `test/data/runtimeEphemeris.test.ts` read NAIF's `de440s.bsp` and `moon_pa_de440_200625.bpc` from the store 2.0's `npm run setup` fills (checked against pinned SHA-256). Without `FRAMES_DATA` the test skips. The new repository needs its own fetch of the two kernels, with the same pins, to run it; that is a download, so it is the new repository's call.
- **The C linker on this Mac.** Above: the machine's SDK and linker disagree. CI's Ubuntu runner isn't affected.
- **Node's version.** CI takes it from 2.0's workflow-level `NODE_VERSION` (24). The new repository's workflow sets its own.
- **The PROJ provider** (CS-2012's decision 12.3, answered B on 2026-12-07): an optional package beside the bindings, outside the runtime's module. The new repository takes on proj.js, PROJ's pins, the grid catalog's trust chain and a JavaScript test runner for it. Grids, `proj.db` and PROJ's WebAssembly never go in the repository: they come through the data seam (grid files decoded by the runtime), by default from Cesium's fork of OSGeo's PROJ-data, pinned by its catalog's SHA-256 (`docs/design/frames-time-crs-runtime-api.md`, section 7.6).

## The new repository's CI

The `runtime` job in 2.0's `.github/workflows/ci.yml` (an owner path, not changed here) becomes the new repository's CI. In the new repository the folder is the root, so each `working-directory: cesium-runtime` goes, and each `node cesium-runtime/scripts/…` becomes `node scripts/…`. Its steps, on `ubuntu-24.04`, with a 30-minute limit, read-only `contents` and no secrets:

1. Check out, with `persist-credentials: false` (`actions/checkout`, pinned to a full commit SHA).
2. The pinned toolchain: `rustup toolchain install`, which reads `rust-toolchain.toml`; print `rustc --version` and `cargo --version`.
3. The crates, as the two lockfiles pin them: `cargo fetch --locked` and `cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml`. Every step after this runs `--offline --locked`.
4. The workspace's tests: `cargo test --workspace --offline --locked`.
5. Node (`actions/setup-node`, pinned; version 24, set in the new workflow). The scripts install nothing.
6. `node scripts/build.mjs --check`.
7. `node scripts/build-shader.mjs --check`.
8. naga built natively: `cargo build --release --offline --locked -p cesium-shader --bin cesium-shader-cli`, then `target/release/cesium-shader-cli glsl vertex vs crates/shader/tests/fixtures/sample.wgsl`.
9. `node scripts/math-vectors.mjs`.
10. The seeded cross-build check with pxfm's AVX and FMA paths required: print `lscpu`'s architecture and model, check `/proc/cpuinfo` for `avx` and `fma`, then `node scripts/math-cross-build.mjs --require-avx-fma`.
11. `node scripts/header.mjs --check`.
12. `node scripts/ctest.mjs`.

Add `node scripts/layering.mjs`, which 2.0 runs through Vitest today. The 2.0 job's `if:` (skip on `schedule` and `workflow_dispatch`, which are 2.0's data tier) doesn't carry over.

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
