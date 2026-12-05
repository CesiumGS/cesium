---
id: CS-1779
title: How do cesium-runtime and Cesium Native build and release together?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
needs: [CS-1777]
---

## Question

How does the Rust runtime get into Native's and the integrations' CMake builds? What form does its native interface take, and how is it generated and versioned? How do versions work across the repositories, and where does Cesium Native in WebAssembly (CS-806) fit? Source: `docs/design/cesium-runtime-and-cesium-native.md` (CS-1457, on hitld/CS-1457-native-design at 597ea142a9, fact-checked: 51 outside facts). Sections 5 and 7. CS-1652's c4.

## Options

Rust in CMake:

- A. Corrosion in Native's CMake, so every build needs Rust (Corrosion 0.6 needs CMake 3.22, against Native's 3.15).
- B. A prebuilt static library and header per platform for each runtime release.
- C. B for releases and A for development.

The interface's form:

- A. A C interface over the same job types and plain-data payloads as the WebAssembly module, with a cbindgen header checked in CI.
- B. A cxx bridge (its C++ side is unsafe, per its README).
- C. Rust crates only.
- D. One message entry point with a serialized schema.

Versions:

- A. The C interface, the payload formats and the styling languages each carry their own version, with additive minor versions and refusal by name; until 1.0, Native and 2.0 each pin one exact runtime version.
- B. One version for all three, so any format change forces a major release.

Where the runtime lives:

- A. Its own repository, cesium-runtime, before Native's first release that links it.
- B. Native builds it from 2.0's repository until a later move.

CS-806 (Cesium Native in WebAssembly): dropped under c2's A, B or E, kept as proposed under C, and the main path under D.

Recommended by the note: C for Rust in CMake; A for the interface; A for versions (separate, with exact pins); A for where it lives; CS-806 follows c2. It asks the Cesium Native team to take a fetched, hash-checked binary dependency in its build and to name the runtime's pinned version in each release's notes.

## Answer (the owner, 2026-12-04)

Asked first whether to take the note's three recommendations for the runtime's own parts together, the owner chose "One at a time":

- The interface: "C interface + cbindgen (Recommended)". A C interface over the same job types and plain-data payloads as the WebAssembly module, with a cbindgen header checked in CI.
- Versions, after asking what the trade-off was: "Separate, exact pins (Recommended)". The C interface, the payload formats and the styling languages each carry their own version, minor versions only add, an unknown version is refused by name, and 2.0 pins one exact runtime release until 1.0.
- Where it lives: "Own repo, before outside use (Recommended)". It moves to its own cesium-runtime repository before any outside project links a release of it, and stays at `cesium-runtime/` here until then.

Rust in Native's CMake build isn't decided here. The owner's answer on CS-1778 made Native's and the plugins' changes a parallel project, so that choice is theirs. CS-806's disposition follows CS-1777's answer (B) and is put to the owner separately.
