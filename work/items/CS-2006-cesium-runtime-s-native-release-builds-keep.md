---
id: CS-2006
title: cesium-runtime's native release builds keep line-table debug info and ship split debug symbols beside the static library, so hosts can symbolicate crash reports
kind: work
state: proposed
created: 2026-12-07
project: CS-1648
---

> **Proposed.** Source: the owner's question on 2026-12-07, "any other flags we should be using on the wasm or rust builds for all of our release builds?", and the CoS's answer. Why now: the `native` profile (`cesium-runtime/Cargo.toml`) keeps symbols for the host's linker but ships no separate debug symbols, so a crash inside the runtime in a native host can't be symbolicated. Unblocks: crash reports from native hosts (CS-1456). Decider: owner. Filed 2026-12-07.

## Done when

- The `native` profile builds with line-table debug info (`debug = "line-tables-only"`) and split debug info, and the release packaging ships the debug symbols beside the static library, one file per platform.
- CS-1781's C test program crashes on purpose in a test build, and the symbolicated stack names the runtime's function and line.
- The library's size without the symbol file is unchanged.
