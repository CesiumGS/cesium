# cesium-runtime

**This directory is designed to move to its own repository, named `cesium-runtime`.** It sits in Cesium 2.0's repository only until then. Until it moves:

- It ships only inside `@cesium/core`'s tarball (the owner's answer: "Inside @cesium/core"). It has no public name or version of its own: its package, `@cesium/runtime-wasm`, is private and kept out of changesets.
- It stays free of imports from the rest of this repository, and nothing in `packages/` imports its source. 2.0 uses only the built package, by name.
- Two checks enforce this: `test/runtimeWorkspace.test.ts` fails on an import in either direction, and `test/importBoundary.test.ts` allows exactly one exception, `BUNDLED_ASSETS`, for `@cesium/core`'s `?url` imports of the package's two built files.

The Cesium runtime's Rust workspace: the shared styling runtime, its private expression tree and the new 3D Tiles decoder, as separate crates, with a WebAssembly package for browsers (CS-1129 A). The design is `docs/design/styling-runtime.md` in Cesium 2.0's repository.

It lives in Cesium 2.0's repository for now and moves out to its own repository, `cesium-runtime`, later (the owner's answer of 2026-11-24, recorded in CS-258's design). So it stays self-contained: nothing here reads a file outside this folder. 2.0 uses only the built package, `@cesium/runtime-wasm`, at the version it pins.

## What is here

| Folder           | What it is                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `crates/ir`      | `cesium-ir`: the expression tree, which is private (see below). Today it holds only the format version constant it names.         |
| `crates/styling` | `cesium-styling`: the styling runtime. Today one trivial job, `scale_column`, which proves the path into a viewer's job system.   |
| `crates/tiles`   | `cesium-3d-tiles`: the new 3D Tiles decoder. Empty.                                                                               |
| `crates/wasm`    | `cesium-runtime-wasm`: the WebAssembly module, a plain C interface over the crates, with no bindings generator.                   |
| `wasm/`          | The package for browsers: the built module, and its job types for a worker pool (`cesium_runtime_jobs.js`).                       |
| `scripts/`       | `build.mjs`: builds the module and writes it into `wasm/`; `--check` fails unless the committed module is what the sources build. |

The workspace has no third-party crates.

## The expression tree is private

The runtime's expression tree, the form its front ends lower styles to, is private to the runtime (CS-1458 A, `docs/design/wgsl-input.md`). It has no public file form, no published schema and no conformance vectors: none of it is a contract with a viewer or an application. What the runtime promises is its job types and the plain data they take and return. The tree may change in any release, and a viewer must never read, write or depend on it.

2.0 used to carry a JSON form of the tree, with a spec (`FORMAT.md`), a schema and an extension registry. CS-1208 retired them, so nothing in 2.0 reads or writes one.

## Building

The toolchain is pinned in `rust-toolchain.toml` (the approved Rust toolchain, with the `wasm32-unknown-unknown` target). rustup installs it on first use.

```sh
cargo test --workspace --offline --locked   # in this folder
npm run runtime                             # at 2.0's root: build, and write wasm/cesium_runtime.wasm
npm run runtime:check                       # the committed module matches the sources (CI runs it)
```

The built module is committed, as 2.0's generated shaders are, so 2.0's tests and builds need no Rust. Change a crate, run `npm run runtime`, and commit the module with the change.

## How a viewer runs it

The runtime plans and compiles; the viewer executes (CS-1131). Its CPU work runs as jobs on the viewer's job system: `wasm/cesium_runtime_jobs.js` is a module a viewer loads by URL into each worker, whose default export runs one job, a pure function of its payload, with its columns transferred in and out. Shared memory is never required. The WebAssembly module's URL is pinned in the job types' own URL when they load (`jobTypesUrl`), so a payload can't name another module. The module is fetched through the job context's `fetch`, which the host provides, never the global one (`test/fetchSeam.test.ts` scans the file), and each worker instantiates it once, on its first job.

One job type exists, `cesium-runtime:scale`: a single-precision column times a factor. 2.0 loads it into its worker pool (`WorkerPool.stylingRuntime()`) and runs it end to end in `test/stylingRuntime.test.ts`.

## Versions

The workspace's version (`Cargo.toml`, `[workspace.package]`) is the package's (`wasm/package.json`) and the module's own (`cesium_runtime_version()`). The job types refuse a module of another version. 2.0 pins one exact version.
