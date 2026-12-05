---
id: CS-1648
title: "cesium-runtime: the Rust runtime in WebAssembly for styling, vector preparation, tile selection and decoding, shared with Cesium Native"
kind: project
state: planned
created: 2026-11-29
---

## Summary

**cesium-runtime** is 2.0's Rust workspace (`cesium-runtime/` in this repository), compiled to WebAssembly for the browser and with a C interface for other engines (CS-1129). Under the WGSL restructure (CS-1458, `docs/design/wgsl-input.md`) it takes the styling languages, lowers them to a private tree and hands the engine WGSL and data buffers. This project gathers what cesium-runtime owns:

- **The runtime itself** builds, ships and loads as job types (CS-1342).
- **Vector preparation:** text shaping, label candidates and collision (CS-1650), as `docs/design/vector-drawing.md` and `docs/design/styling-runtime.md` assign them to the runtime.
- **Tile selection and decoding** move into it (CS-1651), designed in CS-1649.
- **Cesium Native:** one settled relationship (CS-1652, from CS-1457).

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1".

Related: CS-10 (shading and styling input), CS-190 (vector drawing), CS-1456 (native viewers, which builds on CS-1652's answer).

## Note (2026-12-05, pre-release)

The owner, 2026-12-05: "also the cesium-runtime stuff is all pre-release, so we can fiddle with the API and contracts as much as we want until we decide to stabilize it for a release". So cesium-runtime's interfaces, job types, payload formats and C exports aren't one-way doors yet: they can change freely until the owner decides to stabilize them for a release. Decisions about them are architecture choices, reversible until then.
