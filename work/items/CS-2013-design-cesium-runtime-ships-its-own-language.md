---
id: CS-2013
title: "Design: cesium-runtime ships its own language bindings (JavaScript and TypeScript over WebAssembly, C and C++, Rust, C#), so no user of it writes their own"
kind: work
state: done
created: 2026-12-07
project: CS-1648
claimed_by: orch-11-CS-2013
---

> **Planned** by the owner on 2026-12-07: "and the runtime should provide it's own language bindings so every users of it doesn't have to write their own (javascript, C/C++, rust, C#, etc.) with wasm handled appropriately throughout". Source: the owner, at cesium-runtime's move into its own repository (CS-1779). Why now: the new repository's first layout puts bindings either in it or in every consumer, and each consumer writing its own is the duplicate work the move is meant to end. Unblocks: CS-2012's JavaScript layer, CS-1439's 1.x adoption, a native host's adoption through the C interface, and CS-1930's exports.

## What exists

- The WebAssembly module (`cesium-runtime/crates/wasm`) is "a plain C interface over the crates, with no bindings generator". The JavaScript over it is hand-written: the job types for a worker pool (`wasm/cesium_runtime_jobs.js`), the decoded tile's reader (`wasm/cesium_runtime_tile.js`), and 2.0's own layers in `@cesium/core` (`io/stylingRuntime.ts`, `io/tilesetDecode.ts`).
- The C interface (`crates/c`) has a cbindgen header, `c/cesium_runtime.h`, which CS-1779's answer chose, and a C test program.
- CS-1779's answer sets the versions: the C interface, the payload formats and the styling languages are each versioned separately; a minor version only adds; an unknown version is refused by name; 2.0 pins one exact release.
- CS-2004 made the module compile once per pool and be shared through `DecoderContext.wasmModule`.
- `docs/design/cesium-runtime-and-cesium-native.md` compares the integrations' languages: C++ for Native, C# over C++ for Unity, C++ with Python for Omniverse.

## Done when

- A design note in `docs/design/` says what bindings the runtime's repository ships, built and tested there, so that no consumer writes its own. At least these:
  - JavaScript, with TypeScript types, over the WebAssembly module, for browsers and Node;
  - C, and a C++ layer over it;
  - Rust, the crates' own API for Rust callers;
  - C#.
  It also says how a further language is added.
- For each language it covers:
  - how the binding is made: generated (it weighs cbindgen, which is already in use, and the other generators each language has), or written by hand over the C interface;
  - how it is tested against the same vector records and fixtures;
  - how it is versioned under CS-1779's rules;
  - how it is packaged and published: an npm package, a header and library, a crate, a NuGet package.
- It covers WebAssembly throughout:
  - loading: async, or synchronous after a preload, and taking a precompiled module (as `DecoderContext.wasmModule` does);
  - one compile shared across workers, and the main thread against workers;
  - bundlers, Node and content security policies that forbid compiling;
  - module size, and splitting one module into several;
  - memory ownership across the boundary, and zero-copy views;
  - what a trap or a refused job looks like to the caller.
- 2.0 calls these bindings directly, with no wrappers of its own (the owner, 2026-12-07: "yeah sounds good, let's try that, can always adjust as needed later"). So the JavaScript binding meets 2.0's bar for developers itself:
  - TypeScript types;
  - 2.0's conventions: `Instant` as one float64, `AbortError` on teardown, `dispose()`, Float64Array;
  - small pure-JavaScript parts that answer synchronously before the module loads, where 2.0 needs that today (`Instant.fromUtc`);
  - lazy loading, so the globe-only bundle rule (`test/importBoundary.test.ts`, plan 5a's call 32) still holds.
  Ergonomics comes first, judged by what callers must write.
- The JavaScript binding is one TypeScript source, shipped as compiled ES-module JavaScript with `.d.ts` types. That one package serves 2.0 and plain-JavaScript callers such as CesiumJS 1.x; there is no separate JavaScript binding. The note covers:
  - the language level it compiles to, for the oldest browsers a supported viewer needs (2.0 targets ES2023 and Safari 16.4), or two builds;
  - how the WebAssembly file reaches the page through 1.x's build and its users' bundlers;
  - a test that imports it from a plain-JavaScript consumer.
- It keeps the runtime free of side effects and engine types, and keeps large data behind the host-supplied data seam that CS-2012 designs.
- Every new tool or crate is weighed against the no-MPL rule (build tools that only generate files may be MPL) and CS-1792's review.
- It lists the owner's decisions with options and a recommendation, and the build items for the main session to file. It also updates `docs/orchestration/cesium-runtime-move.md` to name the note.

## Not decided here

- What frames, time and CRS expose, and the host-supplied data seam: CS-2012. CS-2012's JavaScript layer is the runtime's binding this note designs, on the owner's word.
- The job types and payload formats themselves: their own items, such as CS-1843 and CS-1908.
- How 1.x, Cesium Native and other integrations adopt the bindings: CS-1439, and the parallel project for Native and the plugins.

## Result (2026-12-07)

The design note is `docs/design/cesium-runtime-language-bindings.md`, named in `docs/orchestration/cesium-runtime-move.md`. It recommends one C interface for every target, wasm32 included, with a generated or checked low layer and a hand-written idiomatic layer per language, one conformance corpus for every binding, and one release version across them. It lists seven decisions for the owner (section 15) and ten build items (section 16), and answers CS-2012's needs of the bindings as interfaces (section 13).

## Answers (the owner, 2026-12-07)

All seven, in the question box, one at a time, with no sub-answers and no added remarks:

- 15.1, how the bindings are made: "A: one C interface (Recommended)".
- 15.2, where per-tick calls run when the page's policy allows no WebAssembly: "D: by mode (Recommended)".
- 15.3, how many WebAssembly modules: "D: one now, split later (Recommended)".
- 15.4, public names and when they publish: "A: @cesium/runtime etc. (Recommended)".
- 15.5, Rust on crates.io before 1.0: "B: git tag until 1.0 (Recommended)".
- 15.6, one version for every binding: "A: lockstep (Recommended)".
- 15.7, which C# runtimes: "A: .NET Standard 2.1 (Recommended)".

A follow-up question the answers raised, the same day, in the question box: under one module the embedded IAU 2006/2000A series reach a globe-only Viewer, against the globe-only bundle rule (`test/importBoundary.test.ts`). The owner answered "(a) Allow small tables (Recommended)", amending that rule for small fixed tables inside the module (the note, section 13, the row on the globe-only rule).
