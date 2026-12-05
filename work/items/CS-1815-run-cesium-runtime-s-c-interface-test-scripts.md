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
