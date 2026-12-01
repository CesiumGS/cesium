---
id: CS-1678
title: Merge CS-1435, cesium-runtime's crates, which add naga 30.0.2
kind: decision
state: done
created: 2026-11-30
project: CS-10
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green, before the bundle."
answered_at: 2026-12-01T00:28:27Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1435 into main? cesium-runtime's IR crate becomes the private cesium-style-tree (no FORMAT, no serialized form, no version); each styling front end (3D Tiles styling, MapLibre expressions, shapefile layers, MVT styles) is its own crate over it; the shader module is its own crate for trusted engine and host shaders only (your CS-1671 A); a test enforces the layering against the real Cargo manifests. It adds the Rust crate naga 30.0.2 (MIT OR Apache-2.0), pinned exactly with the wgsl-in and glsl-out features, and about 30 permissive transitive crates in Cargo.lock. The WebAssembly package @cesium/runtime-wasm is unchanged (name, version, exports, bytes); naga isn't linked into it. The new dependency is why this needs your word.

A Sonnet review found no Important; its three Minors (the layering test's allowed edges tighter, more Cargo table forms, one unreachable branch) go after the pause. cargo build, test and clippy pass; the wasm check matches its sources. It is one of the four items the pause finishes before the bundle.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green, before the bundle.
- B. B. Hold it: The crates stay as they are on main; the bundle goes without it.

Recommended: A. Merge it. naga is the compiler the WGSL route already plans on (CS-57, CS-32); it is pinned, permissively licensed, and kept out of the published WebAssembly.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
