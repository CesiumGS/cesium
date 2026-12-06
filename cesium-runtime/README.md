# cesium-runtime

**This directory is designed to move to its own repository, named `cesium-runtime`.** It sits in Cesium 2.0's repository only until then. Until it moves:

- It ships only inside `@cesium/core`'s tarball (the owner's answer: "Inside @cesium/core"). It has no public name or version of its own: its package, `@cesium/runtime-wasm`, is private and kept out of changesets.
- It stays free of imports from the rest of this repository, and nothing in `packages/` imports its source. 2.0 uses only the built package, by name.
- Two checks enforce this: `test/runtimeWorkspace.test.ts` fails on an import in either direction, and `test/importBoundary.test.ts` allows exactly one exception, `BUNDLED_ASSETS`, for `@cesium/core`'s `?url` imports of the package's two built files.

The Cesium runtime's Rust workspace: the private style tree, a front end over it for each styling language, the shader module, the shared styling runtime, the decoded tile, the source framework and the client tiler, and the new 3D Tiles decoder, as separate crates, with a WebAssembly package for browsers (CS-1129 A, CS-1435, CS-1795). The design is `docs/design/styling-runtime.md` and `docs/design/wgsl-input.md` in Cesium 2.0's repository.

It lives in Cesium 2.0's repository for now and moves out to its own repository, `cesium-runtime`, later (the owner's answer of 2026-11-24, recorded in CS-258's design). So it stays self-contained: nothing here reads a file outside this folder. 2.0 uses only the built package, `@cesium/runtime-wasm`, at the version it pins. (The style tree itself carries no promise to move: it is private to the workspace.)

## What is here

| Folder                        | What it is                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/math`                 | `cesium-math`: the one math crate (CS-1825): the elementary functions through pxfm, ellipsoids and local reference frames, with the vector records that check other builds and 2.0's TypeScript against it.                                                                                           |
| `crates/frames`               | `cesium-frames`: the frames crate (CS-1927), where the reference-frame graph goes (the owner's answer to CS-1924): the time scales (TT, TAI, UTC, TDB) and the leap-second table's one copy, with a vector record that checks other builds and 2.0's `@cesium/time` against it.                       |
| `crates/decoded-tile`         | `cesium-decoded-tile`: the decoded tile (CS-1787 D, CS-1795), every viewer's one tile output: a glTF-shaped tile in one buffer with a float64 origin, a versioned payload format. Its README is the format's text.                                                                                    |
| `crates/source`               | `cesium-source`: the source framework (CS-1795): readers the host drives through open, feed, tile and decode, which never fetch. No reader of a real format yet; one test archive, written for the framework's tests.                                                                                 |
| `crates/tiler`                | `cesium-tiler`: the client tiler (CS-1796): a tile tree for untiled sources on the geographic quadtree (under an explicit root) or Web Mercator's, clipping with a buffer, simplification and small-feature dropping per level, and overzoom past a tiled source's last level. No reader uses it yet. |
| `crates/style-tree`           | `cesium-style-tree`: the style tree, which is private (see below): its expression tree, a column evaluator over feature tables, and its WGSL writer.                                                                                                                                                  |
| `crates/front-3d-tiles-style` | `cesium-front-3d-tiles-style`: the front end for 3D Tiles 1.x styling. Empty.                                                                                                                                                                                                                         |
| `crates/front-maplibre`       | `cesium-front-maplibre`: the front end for MapLibre expressions. Empty.                                                                                                                                                                                                                               |
| `crates/front-shapefile`      | `cesium-front-shapefile`: the front end for shapefile layers. Empty.                                                                                                                                                                                                                                  |
| `crates/front-mvt`            | `cesium-front-mvt`: the front end for MVT styles. Empty.                                                                                                                                                                                                                                              |
| `crates/shader`               | `cesium-shader`: the shader module, with naga's WGSL front end, validator and GLSL writer. **Trusted engine and host shaders only** (see below).                                                                                                                                                      |
| `crates/styling`              | `cesium-styling`: the styling runtime. Today one trivial job, `scale_column`, which proves the path into a viewer's job system.                                                                                                                                                                       |
| `crates/tiles`                | `cesium-3d-tiles`: the new 3D Tiles decoder. Empty.                                                                                                                                                                                                                                                   |
| `crates/wasm`                 | `cesium-runtime-wasm`: the WebAssembly module, a plain C interface over the crates, with no bindings generator.                                                                                                                                                                                       |
| `crates/c`                    | `cesium-runtime-c`: the C interface for native hosts, over the same job types and payloads as the module (see below).                                                                                                                                                                                 |
| `wasm/`                       | The package for browsers: the built module, its job types for a worker pool (`cesium_runtime_jobs.js`), and the decoded tile's reader (`cesium_runtime_tile.js`).                                                                                                                                     |
| `c/`                          | The C interface's generated header, `cesium_runtime.h` (committed), and its C test program, `test/jobs.c`.                                                                                                                                                                                            |
| `reviews/`                    | Security reviews of third-party crates before the runtime takes them (CS-1792): `wgpu-31.md` (CS-1909).                                                                                                                                                                                               |
| `tools/cbindgen`              | The header generator: cbindgen pinned to one exact version, with its own `Cargo.lock`, outside the workspace.                                                                                                                                                                                         |
| `scripts/`                    | `build.mjs` builds the module into `wasm/` (`--check` compares); `header.mjs` writes the header (`--check` compares); `ctest.mjs` runs the C test; `math-vectors.mjs` builds the math crate as WebAssembly and checks it against the same vector records as the native tests.                         |

There are three third-party crates or tools, each pinned to one version:

- naga (MIT OR Apache-2.0), the shader module's, at `=31.0.1` with the features `wgsl-in` and `glsl-out`, the version wgpu 31.0.1 brings (CS-1909). The runtime's own module and its C library don't link it.
- pxfm (BSD-3-Clause OR Apache-2.0), the math crate's transcendentals, at `=0.1.30`. Pure Rust with no dependencies of its own; only `crates/math/src/elementary.rs` calls it (CS-1643, CS-1825).
- The header generator, `tools/cbindgen`, is a build tool outside the workspace: cbindgen (MPL-2.0) at exactly `=0.29.4`, with its crates pinned in that folder's own `Cargo.lock`. None of its code is in the library or the header.

wgpu is reviewed but not yet a dependency: `reviews/wgpu-31.md` approves wgpu `=31.0.1`, on the owner's merge of the review (CS-1792), with two exact feature sets, one for the browser and one for native hosts, and the conditions that go with it. The GPU executor (CS-1910) is the first crate to take it.

## The layers

```text
math  <-  style-tree  <-  front-*                  (a front end depends on the tree and nothing else)
math  <-  style-tree  <-  styling  <-  wasm, c   (the runtime, then the module and the C interface over it)
math  <-  decoded-tile  <-  tiles, source         (the 3D Tiles decoder and the source readers write decoded tiles)
math  <-  decoded-tile  <-  tiler                  (the client tiler charges the job's budget; readers will call it)
math  <-  frames                                   (time scales and leap seconds; the reference-frame graph goes here)
decoded-tile, source  <-  wasm                     (the module runs the source jobs)
shader                                             (the shader module stands alone)
```

The math crate depends on no crate here, and the crates that do math use it rather than math of their own. No crate depends upward, and no front end depends on the runtime (`styling`, `wasm` or `c`). `test/runtimeLayering.test.ts` reads each crate's `Cargo.toml` and fails, naming the crate, on a dependency that points the wrong way or a crate it doesn't know. A new crate goes in its table.

## The style tree is private

The runtime's style tree, the form its front ends lower styles to, is private to this workspace (CS-1458 A, CS-1539 A, `docs/design/wgsl-input.md`). It has no serialized form, no version, no published schema and no conformance vectors: none of it is a contract with a viewer or an application. What the runtime promises is its job types and the plain data they take and return. The tree may change in any release, and a viewer must never read, write or depend on it.

### What the style tree holds (CS-1643)

- **The tree** (`src/tree.rs`, `ops.rs`, `types.rs`): an arena of hash-consed nodes, each with a type (bool, int, float with 1 to 4 lanes, or a string id), an optional unit and whether it may be missing, and a rate (uniform, feature, vertex, fragment). Constants fold when built, through the same functions the evaluator uses; a literal slot never folds. `Tree::listing` prints it as text for tests and debugging.
- **The column evaluator** (`src/eval.rs`, `table.rs`): evaluates a tree's outputs over a feature table's columns in double precision, with a validity bit per row. Strings compare as dictionary ids.
- **The math module** (`math`): the math crate's elementary functions, re-exported. Every transcendental the tree evaluates on the CPU goes through it (see "The math crate" below).
- **The WGSL writer** (`src/wgsl.rs`, over `write.rs`): a WGSL module for 2.0, with one function per output. It emits no loop, and it clamps every table read to the table's length. The GPU isn't held to the CPU's bits: the writer uses WGSL's built-ins and float32 forms (CS-1414).
- **No shader code for other viewers.** The style tree writes no GLSL, and the runtime writes no shader code for CesiumJS 1.x or any other viewer: 1.x takes styling results as data (CS-1778's answer, which covers 1.x too: the owner, 2026-12-05; CS-1439). Generated WGSL kernels for 2.0 stay allowed, and whether the runtime's output can be renderer-agnostic altogether is a separate design (CS-1793).
- **The readback fixture** (`readback/`, `src/readback.rs`): cases with the CPU's answers and the WGSL writer's kernels, written by the crate's own test (`CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites it; `the_fixture_is_current` fails when it is stale). `crates/shader/tests/style_tree_output.rs` runs every WGSL kernel through naga's validator and checks its shape. Cesium 2.0's Lab page `bench/runtimeTree.html` (`npx @cesium/dyno lab runtimeTree`) runs the kernels on WebGPU and compares them with the CPU's answers. That page reads the fixture as test data; no package of 2.0 reads anything here but the built module.

2.0 used to carry a JSON form of the tree, with a spec (`FORMAT.md`), a schema and an extension registry. CS-1208 retired them, so nothing in 2.0 reads or writes one.

## The math crate

`cesium-math` is cesium-runtime's one math crate (the owner's answer to CS-1821: one crate, used inside the runtime's jobs; each viewer keeps its own per-call math, checked against it by a vector record the runtime writes). `docs/design/cesium-runtime-shared-math.md` in Cesium 2.0's repository is its design.

- **The elementary functions** (`src/elementary.rs`, CS-1643): every transcendental the CPU evaluates, through pxfm. pxfm doesn't run the same arithmetic on every target: a hardware fused multiply-add on aarch64, an unfused or emulated one on wasm32 and default x86_64, and on x86_64 a path for `exp`, `expm1`, `atan`, `atan2` and `cbrt` picked at run time by the CPU. What has been checked: native arm64 and wasm32 agree bit for bit on the 4,473 recorded vectors (about 186 per function), with the recorded differences from CORE-MATH; and on a seeded run (CS-1812: 2,048 inputs for each of the 22 elementary functions and the 6 geodetic functions on 3 ellipsoids, 81,920 results) native arm64, native x86_64 under Rosetta (with and without SSE4.1, as Apple's and the default Linux and Windows targets differ) and wasm32 agree bit for bit. That run found one difference, pxfm's `pow(±0, y)` and `pow(±infinity, y)` (its odd-integer test differs by target), which `pow` now decides itself. Rosetta reports no AVX or FMA, so x86_64's run-time AVX and FMA paths haven't run: a real x86_64 CPU with them hasn't run the seeded check yet. CS-1813 will add `tests/seeded_record.rs` (the committed arm64 digests) and `scripts/math-cross-build.mjs --require-avx-fma` to CI, whose runner has them. `tests/elementary_vectors.rs` and `scripts/math-vectors.mjs` check both builds against one record of CORE-MATH's correctly rounded results (`vectors/math.txt`, written by `vectors/generate.rs`, which isn't part of the build), with pxfm's known differences recorded line by line.
- **Ellipsoids** (`src/ellipsoid.rs`, CS-1825): geodetic and Earth-fixed coordinates on any triaxial ellipsoid (WGS84 and the Moon's sphere named), surface normals and the foot of a point, ported operation for operation from 2.0's `packages/core/src/math/ellipsoid.ts`, with its height correction. Two differences from the TypeScript: the Newton iteration stops after 64 steps and refuses the point, and radii are checked when an ellipsoid is made from them.
- **Local reference frames** (`src/local_frames.rs`, CS-1825): east-north-up at a point, ported from 2.0's `eastNorthUpToFixedFrame`, with its special cases at the center and on the polar axis. The other frames 1.x has come when a job needs one.
- **The geodetic record** (`vectors/geodetic.txt`, CS-1825): 1,812 vectors on WGS84, the Moon's sphere and a triaxial test body, written and checked by `tests/geodetic_vectors.rs` from fixed inputs. What it shows, at those vectors and only there: native arm64 and wasm32 builds agree bit for bit (`scripts/math-vectors.mjs`). 2.0's TypeScript agrees bit for bit wherever both sides use only `+ - * /` and `sqrt` (the foot of a point, the normal through an Earth-fixed point, east-north-up, the height from an Earth-fixed point, and where each refuses the center), and within a stated bound where a sine, cosine, arctangent or arcsine is used, since 2.0 takes those from JavaScript's `Math`: longitudes and latitudes within 2 units in the last place, normals within 2⁻⁵¹, positions within 4 × 2⁻⁵² × (largest radius + |height|) meters, about 5.7 nanometers on WGS84's surface (2.0's `test/runtimeMathRecord.test.ts`, which needs no Rust). Neither side's accuracy is stated by the record.
- **No job uses the ellipsoid or local frames yet**: the jobs that need them (the decoded tile's float64 origin and the job types, which CS-1795, the source framework, defines, then the client tiler, CS-1796) aren't built; nothing in the tracker needs this crate yet, and CS-1795 should. The built WebAssembly module doesn't link them, so its size is unchanged.
- Geodesics (CS-1826), projections (CS-1827) and inertial reference frames (CS-1828) come with their items.

## The frames crate

`cesium-frames` is where the reference-frame graph goes (the owner's answer to CS-1924: the whole graph in the runtime, with `@cesium/frames` a thin layer over it). `docs/design/frames-graph-in-cesium-runtime.md` in Cesium 2.0's repository is its design. It depends on the math crate and on no third-party crate. Today it holds what every other part of the graph needs (CS-1927):

- **The time scales** (`src/scales.rs`): TT, TAI, UTC and TDB, ported operation for operation from `@cesium/time`'s `Instant`. A time is TT seconds past J2000, one binary64, as an `Instant` holds it; UTC is milliseconds since 1970, as JavaScript holds it.
- **The leap-second table** (`src/leap_seconds.rs`): `BUILT_IN` (NAIF's `naif0012.tls`) and its expiry (28 June 2027, from IERS Bulletin C 72) are the one copy of the built-in table. `@cesium/time`'s `leapTable.ts` is checked against it, so a new leap second or a new expiry goes here first. `LeapSeconds::from_iers` reads a newer `Leap_Second.dat` a host passes as bytes, with limits on its size and its steps. Past its expiry the table still answers, and `is_expired` says so. The reference-frame graph, when it moves here, keeps `@cesium/frames`' behavior (it answers and warns, naming the expiry); the time side channel (CS-1828) refuses. Whether the graph should refuse too is the owner's question.
- **ERFA's routines** (`src/erfa/`, BSD-3-Clause, its `LICENSE` beside them): TDB − TT (`eraDtdb`), ported from `@cesium/time`'s port, with the sines from the math crate. CS-1828 adds IAU 2006/2000A and Earth orientation here, so the graph and the time side channel share one copy.
- **The time record** (`vectors/time.txt`): the built-in table, then 2,431 vectors over 10 functions, written and checked by `tests/time_vectors.rs` from fixed inputs (each leap second's start on both scales, the expiry, J2000, signed zeros, NaN, the infinities and seeded times over ±317 years). What it shows, at those vectors and only there: native arm64 and wasm32 agree bit for bit (`scripts/math-vectors.mjs`), and 2.0's `@cesium/time` (`test/runtimeTimeRecord.test.ts`, which needs no Rust) has the same leap-second table and agrees bit for bit wherever both sides use only `+ - * /`, `floor` and comparisons (UTC to TT and back, TAI, the two-part Julian date, both TAI − UTC lookups). TDB − TT, where 2.0 takes its sines from JavaScript's `Math`, agrees within the larger of 2⁻⁵⁸ s and 4 units in the last place (measured on Node 24: 5 of 212 vectors differ, by at most 4.3 × 10⁻¹⁹ s); TDB and its inverse agreed bit for bit at every vector, with bounds of one and four units in the last place stated. Neither side's accuracy is stated by the record; `test/erfa.test.ts` checks TDB − TT against pyerfa.
- **Not yet:** nothing in the WebAssembly module or the C interface calls it, so neither changes; UT1 waits for Earth orientation (CS-1828); the ISO 8601 reader and formatting stay in `@cesium/time`.

## The shader module compiles trusted shaders only

`cesium-shader` is for the engine's own shaders and the host's (CS-1671 A): styling that crosses a trust boundary is declarative, content never carries shader code, and Slang and WGSL are for trusted code only. It is a library today (parse and validate a WGSL module); the checks and the WebAssembly build come with their items (CS-1460).

## Building

The toolchain is pinned in `rust-toolchain.toml` (the approved Rust toolchain, with the `wasm32-unknown-unknown` target). rustup installs it on first use.

```sh
cargo fetch --locked                        # once: naga and its crates, and pxfm
cargo test --workspace --offline --locked   # in this folder
cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml   # once: the header generator's crates
npm run runtime                             # at 2.0's root: build, and write wasm/cesium_runtime.wasm and c/cesium_runtime.h
npm run runtime:check                       # the committed module and header match the sources
npm run runtime:c                           # build the C library and run the C test program against it
npm run runtime:math                        # the math and frames crates as WebAssembly, against the native tests' vector records
node cesium-runtime/scripts/math-cross-build.mjs   # the seeded cross-build check: native, x86_64 (Rosetta, on a Mac) and wasm32, line by line
```

The built module is committed, as 2.0's generated shaders are, so 2.0's tests and builds need no Rust. Change a crate, run `npm run runtime`, and commit the module with the change.

## How a viewer runs it

The runtime plans and compiles; the viewer executes (CS-1131). Its CPU work runs as jobs on the viewer's job system: `wasm/cesium_runtime_jobs.js` is a module a viewer loads by URL into each worker, whose default export runs one job, a pure function of its payload, with its columns transferred in and out. Shared memory is never required. The WebAssembly module's URL is pinned in the job types' own URL when they load (`jobTypesUrl`), so a payload can't name another module. The module is fetched through the job context's `fetch`, which the host provides, never the global one (`test/fetchSeam.test.ts` scans the file), and each worker instantiates it once, on its first job.

One module serves every job type, and each instance runs one: the job type is pinned in the module's URL beside the WebAssembly module's (`jobTypesUrl(jobsUrl, wasmUrl, job)`), so a payload can't choose it either. The job types:

- `cesium-runtime:scale`: a single-precision column times a factor, the trivial job. 2.0 loads it into its worker pool (`WorkerPool.stylingRuntime()`) and runs it end to end in `test/stylingRuntime.test.ts`.
- `cesium-runtime:source-open`, `source-feed`, `source-tile` and `source-decode` (CS-1795): a source the host reads (`crates/source`). Open and feed answer with needs and a state, or the source's index; tile answers with a tile's needs; decode answers with a decoded tile (`crates/decoded-tile`), copied out of the module's memory once and transferred. The host fetches every need itself, with its own credentials. 2.0's `test/runtimeSourceFramework.test.ts` runs them on worker threads, and reads the decoded tile in place over the module's memory, with no copy. No 2.0 source kind uses them yet.

`wasm/cesium_runtime_tile.js` reads a decoded tile in place, as typed arrays over the buffer it is given (`readDecodedTile`), checking its structure first. Its lifetime rule is in `crates/decoded-tile/README.md`: over the module's memory, a view lasts until the next call that may grow the memory, and the address until the result's release.

## The C interface

Native hosts (C, C++, and through C, C# and Python) call the runtime through `cesium-runtime-c` (CS-1781; CS-1457's note, `docs/design/cesium-runtime-and-cesium-native.md`, section 5). It runs the same job types on the same plain-data payloads as the WebAssembly module. One job type exists here so far, `cesium-runtime:scale`, as `cr_scale`; the source job types and the decoded tile come to it with the tile pipeline's C build item (CS-1649's section 11, item 11).

- **The header** is `c/cesium_runtime.h`, generated by cbindgen from `crates/c/src/lib.rs` and committed. `npm run runtime:check` fails when it isn't what the sources generate, so a change to the exports is a visible diff.
- **The library** is one static library, `libcesium_runtime.a` (`cesium_runtime.lib` with MSVC): `cargo build --profile native -p cesium-runtime-c`, in `target/native/`. rustc names the system libraries a host links with it (`--print native-static-libs`; `scripts/ctest.mjs` asks).
- **Ownership:** inputs are borrowed for the call only; a result is the runtime's until `cr_result_release`, immutable, and any thread may read it or release it, once. A release must come after every read of the result and of its column views; nothing waits for a reader.
- **Errors are values:** a status, and a message written into room the host provides (`cr_message`).
- **No panic crosses the interface.** Every export runs inside a guard that catches an unwind and returns `CR_STATUS_PANIC` with the panic's message; a test reads the source and fails on an export that doesn't. Catching needs unwinding, so the library builds with the `native` profile (`panic = "unwind"`), and the crate refuses to compile with the release profile's `panic = "abort"`, which stays right for the WebAssembly module. Rust's default panic hook still prints a caught panic's message to standard error.
- **Versions** (CS-1779): the C interface (`cr_interface_version`), each payload format (by job type) and each styling language (by name) carry their own `major.minor`. A minor version may add functions, constants, job types, and fields at the end of a payload struct the host passes in (an older host passes a shorter struct, so the runtime reads `version` first, and each field through the raw pointer, never through a reference to the whole struct, a later field only when the host's `version.minor` has it); it never changes an existing function's signature or the layout of `cr_version`, `cr_column` and `cr_message` (those are a major version). `cr_require` refuses another major version, a newer minor version, or an unknown name, naming it. The runtime has no styling language yet (its front ends are empty), so it refuses every language name. Until 1.0, a host also pins one exact runtime release (`cr_runtime_version`).
- **Memory and alignment:** only the reservation for a result's column can fail softly (`CR_STATUS_NO_MEMORY`); any other allocation failure aborts the process, as Rust's allocator does, and no panic crosses. Every pointer the host builds and the runtime reads or writes through (`error`, `out`, `payload`, `values`) is checked for alignment; a name is read for at most `CR_NAME_MAX` (256) bytes, and a longer one is refused.
- **Release builds:** `cargo build --release --workspace` is refused by design: the release profile aborts on a panic, which the C crate can't allow (it stops at compile time). Build the WebAssembly module with `npm run runtime` (`-p cesium-runtime-wasm`), the C library with `--profile native -p cesium-runtime-c`, and use `cargo test --workspace` for tests.
- **The C test program** (`c/test/jobs.c`) links the static library and runs the scale job, then the version and error checks: `npm run runtime:c`. It has run on macOS. The MSVC path in `scripts/ctest.mjs` has been written and read, not run (it passes `/MD` for rustc's dynamic C runtime, also untested).

## Versions

The workspace's version (`Cargo.toml`, `[workspace.package]`) is the package's (`wasm/package.json`) and the module's own (`cesium_runtime_version()`). The job types refuse a module of another version. 2.0 pins one exact version.
