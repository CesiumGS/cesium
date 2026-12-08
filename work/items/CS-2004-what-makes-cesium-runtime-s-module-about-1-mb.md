---
id: CS-2004
title: "What makes cesium-runtime's module about 1 MB with the text jobs, and what cuts it: a measured breakdown by crate and function, wasm-opt, unused read-fonts and harfrust features, and one compile per page shared with every worker"
kind: work
state: planned
created: 2026-12-07
project: CS-1648
needs: [CS-1898]
---

> **Planned** by the owner on 2026-12-07, answering CS-1898 "Measure before merging", after asking: "why is that so big? would love for there not to be a second module; any way to cut down the size of the text support?" CS-1326 (text shaping, branch `hitld/CS-1326-text-shaping-jobs`) merges after this, so it needs no merge-blocking review of its own beyond that branch's.

CS-1326's text jobs grow `cesium_runtime.wasm` from 84,435 to 1,023,564 bytes, and each job type compiles all of it in every worker that runs it. The release profile already builds for size (`opt-level = "z"`, fat LTO, one codegen unit, `panic = "abort"`, stripped). No breakdown has been measured. The owner would rather keep one module than add a second one for text.

## Done when

- A measured breakdown of the module with the text jobs, by crate and by its largest functions and data (twiggy, or cargo-bloat on the wasm32 target), is recorded in CS-1326's crate README. It names what harfrust's shapers and Unicode tables and read-fonts' table parsers each cost.
- Each candidate cut is tried and its saving recorded: binaryen's `wasm-opt -Oz` on the built module; turning off harfrust and read-fonts features the label and glyph-table jobs don't use, where the crates allow it; and code the jobs never reach. A cut that drops a script's shaping is named as such and not taken without the owner.
- The same `wasm-opt -Oz` step runs on naga's shader module (CS-57's `crates/shader` module, 1,010,059 bytes at its size record) once CS-57 is on main, and the build runs it for both modules from then on, with each module's size record updated. The owner, 2026-12-07: "i assume we'll want to do the same wasm-opt thing to the bundle once naga is in there, too".
- The job types compile the module once per page and share the compiled `WebAssembly.Module` with every worker that runs a runtime job, rather than once per job type per worker. The compile time and per-worker memory before and after are measured as a Dyno run.
- The result, with the module's size after the cuts, goes to the owner with a recommendation for CS-1326's merge as one module.

## Not decided here

- A second module for text: the owner would rather not. Raise it only if the measured cuts leave the size unworkable, with the numbers.
- naga's shader module (CS-57, about 1 MB) stays a separate module by its own design; this item runs wasm-opt on it and changes nothing else.
