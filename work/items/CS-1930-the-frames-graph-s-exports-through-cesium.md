---
id: CS-1930
title: The frames graph's exports through cesium-runtime's WebAssembly module and C interface, with CS-1781's C test program placing a list of reference frames
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1929, CS-1781]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- The frames graph's functions are exported through the WebAssembly module and the C interface, the same functions through both.
- CS-1781's C test program places a list of reference frames on macOS and Windows.

## Notes

Item 4. In milestone CS-1786 (cesium-runtime serves hosts outside the browser).

The owner, 2026-12-05, asked where the graph's build items go: "All four in alpha.1 (Recommended)". Committed to milestone CS-1786, clause c4.
