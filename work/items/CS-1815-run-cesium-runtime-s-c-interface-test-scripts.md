---
id: CS-1815
title: Run cesium-runtime's C interface test (scripts/ctest.mjs, MSVC) on Windows
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1781]
---

> **Source:** CS-1781's Opus security review (2026-12-05), relayed by orch-11. CS-1781's done-when asks for a C program that links the library on macOS and Windows; it has only run on macOS. This runs on the Windows machine.

## Done when

- `node cesium-runtime/scripts/ctest.mjs` builds and runs the C test program against cesium-runtime's C interface with MSVC on Windows, and passes.
- The run's output and the toolchain versions are recorded on this item.
- Anything Windows-specific it finds (calling convention, alignment, the header under MSVC) is fixed here or filed.

## The commands to run (2026-12-05, orch-11, after CS-1781 merged at 9f9922b644)

On the Windows machine, in a checkout of `cesium-2.0-webgpu-poc` at or after 9f9922b644 (from the bundle, as usual), in an **"x64 Native Tools Command Prompt for VS 2022"** (so `cl` and `lib` are on the path), with rustup installed:

```bat
cd <the checkout>
rustup show
cd cesium-runtime
cargo fetch --locked
cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml
cd ..
node cesium-runtime/scripts/header.mjs --check
node cesium-runtime/scripts/ctest.mjs
```

`rustup show` installs the toolchain `rust-toolchain.toml` pins (with the `x86_64-pc-windows-msvc` host). `ctest.mjs` builds `cesium-runtime-c` with the `native` profile, links the C test with `cl` (`/MD`, untested until this run), runs it, and compiles the header alone as C++ (`cl /TP /Zs`). Record here: its full output, `rustc -vV`, `cargo -V`, `cl` (its banner line), and Node's version. If `cargo fetch` can't reach crates.io, say so; nothing else is fetched.
