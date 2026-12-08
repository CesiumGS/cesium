---
id: CS-2012
title: "Design: frames, time and CRS as cesium-runtime's API for every viewer: which repository owns the JavaScript layer, what CesiumJS 1.x and a host that embeds it call, and how much of @cesium/time and @cesium/crs moves"
kind: work
state: planned
created: 2026-12-07
project: CS-1648
needs: [CS-1924]
---

> **Planned** by the owner on 2026-12-07: "also for the cesium-runtime, i want the reference frame graph to be accessible from it (and time and crs packages in addition to frames). do we have a design for that? cesium-runtime will end up getting consumed by cesiumjs 1.x" and, asked whether to file it and where it runs, "File it, run here first". Source: the owner, at cesium-runtime's move into its own repository (CS-1779). Why now: the move decides which repository each layer lives in. Unblocks: CS-1929 to CS-1931 and CS-1827 built against an API other viewers can call, and CS-1439's later steps for 1.x.

## What exists

- `docs/design/frames-graph-in-cesium-runtime.md` and CS-1924's answer (A): the whole reference-frame graph goes into the runtime. It is queried once a tick in one batch on the caller's thread, and `@cesium/frames` becomes a thin layer over it. The build items are CS-1929, CS-1930 and CS-1931. Its section 9 offers 1.x the graph, but leaves how 1.x adopts it to CS-1439.
- Time: the time scales and the leap-second table are in the runtime's frames crate (CS-1927). IAU 2006/2000A is planned (CS-1828). `@cesium/time`'s conversions stay in TypeScript, checked against the runtime by a vector record (CS-1924's recommendation), so `Instant.fromUtc` stays synchronous.
- CRS: CS-1827 puts projection math in the runtime (proj4rs and closed forms), called in batches by `@cesium/crs`. EPSG lookups and grid datum shifts stay with PROJ behind CS-882's seam. `docs/design/cesium-runtime-shared-math.md`'s decision 11.3 (B) kept general reprojection in `@cesium/crs` for now. Engineering frames, tidal datums and geoid grids are in `@cesium/crs` only.
- Every design so far ends at the runtime's WebAssembly and C exports, with 2.0's packages as the only JavaScript over them.

## Done when

- A design note in `docs/design/` says which repository owns the JavaScript (and TypeScript type) layer over the runtime's frames, time and CRS. One option is 2.0's `@cesium/frames`, `@cesium/time` and `@cesium/crs`, with 1.x depending on them. Another is bindings the cesium-runtime repository ships, which 2.0's packages and 1.x both wrap. It weighs at least those two, with what each means for 1.x, for a host that embeds 1.x, for a native host through the C interface, and for 2.0's own API. Following the owner's preference, it judges options first by what the people using the API must write and watch out for.
- It says what 1.x calls for each:
  - reference frames: placing a list in a root once a tick, and batched transforms of points;
  - time: conversions between UTC, TAI, TT, TDB and UT1, the leap-second table, and Earth orientation;
  - CRS: projection and reprojection, datums and geoid heights.
  It also says how each maps onto 1.x's existing types: `JulianDate`, `Transforms`, `Ellipsoid` and `Cartographic`.
- It says how much of `@cesium/time` moves past the tables, given the synchronous `Instant`. It also covers how much of `@cesium/crs` moves: the EPSG registry, grid-based datum shifts and PROJ's role, engineering frames, tidal datums and geoid grids. Each move is weighed against the no-MPL rule, CS-1792's crate reviews and the globe-only bundle rule (`test/importBoundary.test.ts`, plan 5a's call 32).
- It names how a host supplies data the runtime doesn't embed, such as newer EOP or leap-second tables, grids and an EPSG catalog, with the runtime doing no I/O (CS-1457).
- It lists the owner's decisions with options and a recommendation, and the build items for the main session to file. It also updates `docs/orchestration/cesium-runtime-move.md` to name the note.

## Not decided here

- The graph's internals, the tick query and the crossing: `docs/design/frames-graph-in-cesium-runtime.md`, CS-1929 to CS-1931.
- The projection math's crate choice: CS-1827.
- How 1.x adopts the runtime in its own repository, and its team's schedule: CS-1439 and the 1.x team.
- Styling, tiles and sources: their own designs.
