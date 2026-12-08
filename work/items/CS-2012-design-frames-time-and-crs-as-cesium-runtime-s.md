---
id: CS-2012
title: "Design: frames, time and CRS as cesium-runtime's API for every viewer: which repository owns the JavaScript layer, what CesiumJS 1.x and a host that embeds it call, and how much of @cesium/time and @cesium/crs moves"
kind: work
state: done
created: 2026-12-07
project: CS-1648
needs: [CS-1924]
claimed_by: orch-11-CS-2012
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
- **The owner's addition (2026-12-07, relayed by the chief of staff while the item was claimed):** the design covers everything an outside host that embeds CesiumJS 1.x takes from 2.0's `@cesium/frames`, `@cesium/crs`, `@cesium/time` and `@cesium/core` today (such a host copies parts of those packages' sources), made reachable from cesium-runtime. For `@cesium/core` that means whatever non-rendering code a host uses (math and geodesy, for example), not only frames, time and CRS. Rendering code is out of scope. The host's list of modules and calls, in generic terms, folds in as the requirements the design meets.

## The owner's direction (2026-12-07)

Given while the item was claimed, relayed by the chief of staff, and taken as the design's direction, not open questions. `docs/design/frames-time-crs-runtime-api.md` quotes each and says what it settles.

1. "and seems like we need to get those side effects out of the core library here, ideally the runtime is just math (and maybe some shared math stuff?)"
2. "i think the host probably need to supply the PROJ data, it's too big to keep in the runtime, so we probably need some seam there to allow for PROJ, some reference frame service, etc. to provide the data. runtime is just the transformation stuff"
3. "and the runtime should provide it's own language bindings so every users of it doesn't have to write their own (javascript, C/C++, rust, C#, etc.) with wasm handled appropriately throughout". This answers which repository owns the JavaScript layer: the runtime's own binding. How the bindings are built is CS-2013's.
4. Asked "do 2.0s thin wrappers need to exist? why not call the runtime language bindings directly?" and recommended to drop them: "yeah sounds good, let's try that, can always adjust as needed later". A trial, open to revisiting: 2.0 calls the binding directly, `@cesium/core` keeps only the engine glue, and the umbrella re-exports the binding's names.
5. "the frame graph holding curivlinear transform nodes interacts with the defomration stuff with PROJ, right? that needs to be part of the overall design of who's computing what, since we need the renderer to be able to do tesselation on the fly for warps". The note's section 7.8 and its decision 12.5 answer it.
6. On PROJ's data: "we have [Cesium's fork of OSGeo's PROJ-data], to lean on here already, too, would that work instead of embedding in the runtime repo?", then "yeah, it's a fork of osgeo's proj-data with a few additions to it, otherwise it's the same". (The bracket stands for the repository's name, kept out until it is confirmed public.) Grids never go in the runtime repository; the PROJ provider's default grid source is that fork, pinned by its catalog's SHA-256.

## The owner's answers (2026-12-07)

Recorded as given. The note's section 12 has each question and its options.

- **12.1** (do the EOP table and the series stay embedded?): the owner first asked "how tiny is tiny? maybe we can amend the math only rule to super small data like this", was told the sizes (leap seconds about 1.4 KB; the IAU 2006/2000A series tens of KB of fixed model coefficients that never change; EOP 2.3 MB as text or a few hundred KB packed, updated weekly), and chose "Amend: small fixed in, EOP out (Recommended)". The rule becomes math plus small fixed tables the math can't run without; leap seconds and the series stay embedded, a newer leap-second table still bindable; the EOP table is a release-pinned file through the data seam, known by hash and refused by name when missing (the note's gloss: option B for the EOP, CS-1925's pattern). It amends direction 1.
- **12.2** (who evaluates a resolved operation?): "B: runtime, provider opt-in (Recommended)".
- **12.3** (where does the PROJ provider ship?): asked twice. The first answer, "B: runtime repo, optional (Recommended)", was given on a misstated premise (that the frames, time and crs packages were already going away, which is 12.4 and open). Asked again with the correction ("my claim that you'd made the packages go away was wrong; that's 12.4. My other reason holds: under A, a host that embeds 1.x installs a 2.0 package only to get PROJ."), the owner answered "Keep B: runtime repo (Recommended)". The note had recommended A. The reason, as stated in the question the owner kept B on, is a host's dependency on the runtime alone.
- **12.4** (do `@cesium/frames`, `@cesium/time` and `@cesium/crs` stay as thin re-exports, or go away?): "A: thin re-exports (Recommended)". They stay as thin packages that re-export the binding, keeping CS-616's names; `@cesium/time` keeps `Clock` and the time-zone formatting.
- **12.5** (how does a warp draw through an operation with no GPU form?): the owner first asked "can you give me a concrete example? i'm not sure about the tradeoffs here", was given one (a 30 km corridor in a CRS only the host's own coordinate function handles), then said: "i think A, isn't this what the khr_interactivity application function thing is for? so they can supply their function to the runtime?" So A: a true black box is refused for warped drawing, by name, and the refusal names both routes (supply the function as an application curvilinear function, a KHR_interactivity graph; or place the content rigidly).
- **12.6** (who decodes grid files?): "well, eventually the runtime is going to do tileset decoding and client-side transcoding of tiles, which will likely include things like geotiffs, so i think A, right?" (confirmed right). So A, against the note's recommendation: the runtime decodes grid files through reviewed crates under CS-1792, one TIFF reader shared with CS-1807, as a sandboxed job on bytes the host fetched. It amends direction 2's wording: the runtime holds the transformation math and the decoders of the formats it reads; the host supplies the data.

All six decisions are answered.

## Not decided here

- The graph's internals, the tick query and the crossing: `docs/design/frames-graph-in-cesium-runtime.md`, CS-1929 to CS-1931.
- The projection math's crate choice: CS-1827.
- How 1.x adopts the runtime in its own repository, and its team's schedule: CS-1439 and the 1.x team.
- Styling, tiles and sources: their own designs.
