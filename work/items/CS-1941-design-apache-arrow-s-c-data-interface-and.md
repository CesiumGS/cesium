---
id: CS-1941
title: "Design: Apache Arrow's C Data Interface and GeoArrow for cesium-runtime's column payloads, and what stays the runtime's own"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
---

> **Source:** the owner, 2026-12-05, asked: "are there any other places in our overall design where we've reinvented something that an open standard would apply to and replace/make better?" A survey of the design notes found this case, and the owner asked for it to be filed.

## Done when

- A design note in `docs/design/` maps cesium-runtime's column payloads onto Apache Arrow's columnar format and its C Data Interface (and GeoArrow for geometry), one payload at a time:
  - the feature-table input and result columns (`docs/design/cesium-runtime-and-cesium-native.md`, section 5.3; `crates/style-tree/src/table.rs`);
  - the time side channel's plain columns (CS-1788);
  - the tile session's tick columns (`docs/design/tile-pipeline-in-cesium-runtime.md`, section 6.1);
  - the frames graph's batched placements (`docs/design/frames-graph-in-cesium-runtime.md`, section 5.1);
  - the decoded tile's property tables, which already use Arrow's validity bitmaps and `rows + 1` string offsets (`cesium-runtime/crates/decoded-tile/README.md`).
- It says what stays the runtime's own and why: the decoded tile's geometry tables (Arrow has no mesh model; CS-1787 D, CS-1794), and any payload where Arrow's schema costs too much per tick.
- It costs the crossing: the C Data Interface's release callback across WebAssembly into JavaScript, any reader library and its size, and a measurement in Dyno of one tick payload both ways.
- It checks the Arrow and GeoArrow specifications' status and versioning, with sources dated, and how CS-1779's payload versioning would change.
- Options with a recommendation, and decision items for the owner. The note settles none of them. cesium-runtime is pre-release (CS-1648), so none is a one-way door.
