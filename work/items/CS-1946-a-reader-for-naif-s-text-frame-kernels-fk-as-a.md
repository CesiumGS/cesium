---
id: CS-1946
title: A reader for NAIF's text frame kernels (FK) as a host input to cesium-runtime's reference-frame graph, under CS-1792's rules
kind: work
state: proposed
created: 2026-12-05
project: CS-1648
needs: [CS-1929]
---

> **Source:** the owner, 2026-12-05, asked: "are there any other places in our overall design where we've reinvented something that an open standard would apply to and replace/make better?" A survey of the design notes found this case, and the owner asked for it to be filed ("let's export 5 and 6, too").

## Done when

- A host can load reference-frame definitions from NAIF text frame kernels (FK) into cesium-runtime's graph (CS-1929): the frame classes the graph already mirrors (fixed offset, two-vector, and so on; `docs/design/bodies-frames-and-engineering-coordinates.md`), with unsupported classes refused by name.
- The FK reader follows CS-1792's rules for readers of untrusted input (a reviewed crate or a small parser of our own, fuzzed, sandboxed, with limits).
- Tests load a mission's published FK and compare placements with SPICE's.

## Notes

Proposed: the owner asked for it to be filed but chose no release. It needs CS-1929, the graph itself.
