---
id: CS-1941
title: "Design: Apache Arrow's C Data Interface and GeoArrow for cesium-runtime's column payloads, and what stays the runtime's own"
kind: work
state: done
created: 2026-12-05
project: CS-1648
claimed_by: orch-11-CS-1941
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

## Result (2026-12-05)

`docs/design/arrow-and-geoarrow-for-runtime-payloads.md`. The sources, each read on 2026-12-05, are in `handbook/src/sources.ts` (`arrowColumnar`, `arrowCData`, `geoarrow` and others).

- The runtime's columns already match Arrow's layouts bit for bit almost everywhere: the feature table's columns, the decoded tile's property tables (validity, booleans and string offsets), `CRTV`'s columns and the placement rows. The style table's string dictionary is the exception: it is rebuilt once per table.
- What stays the runtime's own: the decoded tile's geometry (Arrow has no mesh, GeoArrow 0.2 no triangle and no float32), the time channel `CRTC`, every buffer that crosses a worker (the C Data Interface is in-process only), and the GPU's buffers.
- Measured in Dyno (measurement `m-2026-12-06T01-09-42-978Z-639f`, run `2026-12-06T01-17-32-944Z-apple-metal-3`, quiet; run `2026-12-06T01-24-53-892Z-apple-metal-3` on a busy machine agrees): one tick of placement rows as Arrow's C Data Interface, with the schema read once, costs about 1.4 times the runtime's own column views at 1 row, 1.3 at 16, 1.04 at 256, and no clear difference at 4,096. With the schema each tick, about 17, 10, 2.9 and 1.1 times.
- Four decisions for the owner, written out in the note's section 7 for the main session to file, each with a recommendation: an Arrow export at the C interface for the payloads that cross once per content (7.1 B); Arrow-compatible columns as a rule (7.2 A); no GeoArrow payload now (7.3 A); a producer written from the specification, with no Arrow crate (7.4 A).

## Result: the owner's answers

The owner's answers of 2026-12-05, quoted:

- 7.1: "B: C export, per content (Recommended)". Asked when to build it: "When a host asks (Recommended)". The export is a proposed item that starts only once a native host wants Arrow.
- 7.2: "B: no rule (Recommended)". Before answering, the owner said: "i could imagine other use cases needing other layouts...this arrow thing feels like we're trying to force something...what's going on here?" There is no Arrow-layout rule; each payload chooses the layout its use needs.
- 7.3: "A: none now (Recommended)".
- 7.4: "Decide when built". The export's own item decides it; option A stays the note's recommendation there.

What Arrow buys is interop for native hosts. It does not buy speed, safety or trust. The cost is a second export path. The note's framing now says so, and it is judged again when a real host asks.

Proposed item title: The runtime's C interface exports the feature-table input, the result columns and a decoded tile's property tables as Arrow C Data Interface arrays, with a test that reads each through nanoarrow
