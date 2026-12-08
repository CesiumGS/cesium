---
id: CS-1958
title: "Third-party notices for code linked into cesium-runtime's module: pxfm, Rust's std and compiler-builtins"
kind: work
state: done
created: 2026-12-05
project: CS-1648
claimed_by: orch-11-CS-1958
---

> **Source:** CS-1909's review, relayed by orch-11 on 2026-12-05: pxfm (confirmed in the shipped module), Rust's std and compiler-builtins aren't credited in `@cesium/core`'s LICENSE.md.

## Done when

- Every crate linked into the shipped WebAssembly module and C library is listed with its license, from `cargo` metadata, and its notice is carried where the package ships it.
- A check fails the build when a linked crate has no notice.
- Done before the first release that ships the runtime's module.
