# The reference-frame and transform graph in cesium-runtime: what moves, the boundary, the measured crossing, and what stays in each viewer (design note, 2026-12-05)

**What this holds:** The design CS-1880 asks for. The owner asked "how much of the frame graph idea could we pull into cesium-runtime? that seems like a very valuable thing to be able to share across viewers", and chose the reference-frame and transform graph, not the render pass graph. This note places each part of 2.0's graph (reference frames and their time-dependent edges, time scales, Earth orientation, ephemerides, curvilinear maps and warps, anchors and placements) either in cesium-runtime or in each viewer, with a reason (section 4). It defines the boundary: what crosses, on which thread, who owns the tables, and how a tick's work is batched into one crossing (section 5). It measures the crossing in Dyno, per call and per batch, against today's `@cesium/frames` (section 6). It says how the runtime's results are checked against today's (section 7), in what order the move goes so nothing is built twice (section 8), and what a second viewer gets (section 9). The decisions for the owner are in section 11 and the build items in section 12. **The note settles none of the decisions.** The only thing built is the measuring harness (section 6.1).

**Read first:** "At a glance" (section 1), "The boundary" (section 5), "What the crossing costs" (section 6) and the decisions (section 11).

**What it read.** This branch at `bcdc46a779` (main at `ce817e37a8` as dispatched, 2026-12-05) for code, design notes and items, and at `fc8cd0cb70` for the review's fix round; CS-1518's branch, `hitld/CS-1518-placement-graph-design` at `494a412576`, for `docs/design/placement-graph.md`, not merged when read. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Dyno runs are cited by run ID, and their values stay in the results store: this note gives ratios and words only. "Can't tell" means neither a run nor a source says. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Exists_: built on this commit, _checked_.
- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 11.

**Words.** As AGENTS.md has them: a _reference frame_ is a coordinate system with a placement (ICRF, ITRF, a site's east-north-up); a _tick_ is one pass of the engine loop; _render space_ is the coordinates the GPU draws in, and the _render root_ is the reference frame a view's camera numbers are in. An _anchor_ is a world's top-level node whose place in render space is set per view (`docs/design/placement-graph.md`). A _crossing_ is one call from a viewer's code into the runtime's WebAssembly or C interface. _Precision_ is how finely a value is held, _accuracy_ how close it is to the truth against a stated reference, and _agreement_ whether two computations give the same bits or results within a stated bound; this note keeps the three apart.

**Its inputs:**

- CS-1880's done-when, and the brief's architecture of 2026-12-05: one decoded-tile interface (CS-1787), one pipeline (CS-1649, CS-1651), every time-bound value in the runtime's side channel (CS-1788), no shader code through the runtime to any renderer (CS-1778; renderer-agnostic output is CS-1793's), battle-tested crates reviewed for security (CS-1792).
- CS-1821's answer: one math crate in the runtime, used inside its jobs; each viewer keeps its own per-call math, checked against the runtime by a vector record. CS-1825 built it (`cesium-runtime/crates/math`).
- CS-1824's answer: the runtime converts inertial positions by IAU 2006/2000A, ported from `@cesium/frames`, with Earth orientation, leap seconds and the series embedded and refreshed at each runtime release; times past the snapshot's predictions are refused. CS-1828 builds it, for the time side channel.
- The pre-release rule (the owner on CS-1648, 2026-12-05): cesium-runtime's job types, payloads, C exports and contracts can change freely until a release stabilizes them. So this note makes the interface calls itself (section 10) and asks the owner only about architecture direction.
- `docs/design/cesium-runtime-shared-math.md` (CS-1783), `docs/design/transform-graph.md`, `docs/design/bodies-frames-and-engineering-coordinates.md`, `docs/design/placement-graph.md` (CS-1518, on its branch), `docs/design/tile-pipeline-in-cesium-runtime.md` (CS-1649: the session in a worker, CS-1833's answer), CS-1781's C interface (`cesium-runtime/README.md`, "The C interface").
- CS-597's widened note (2026-12-05): the evidence suite for geospatial math, transforms and accuracy. This note uses it and doesn't design it.

## 1. At a glance

| Part | Where it goes | Status | Section |
| --- | --- | --- | --- |
| Time scales and leap seconds (`@cesium/time`'s `Instant`, `LeapSeconds`, TDB) | The runtime's frames crate; `@cesium/time` keeps its `Instant` type; whether its conversions call the runtime or stay in TypeScript is decision 11.1 | Design for the crate; Open (11.1) for `@cesium/time` | 4.1 |
| Earth orientation: IAU 2006/2000A, the EOP table, ITRF's edge | The runtime, as CS-1828 ports it, in the same frames crate, so the graph and the time side channel use one copy | Decided (CS-1824) for the port; Design for where | 4.2 |
| Ephemerides and the Moon's orientation (SPK, Chebyshev, the lunar PCK) | The runtime's frames crate; where the data comes from is a decision | Open (11.2) | 4.3 |
| The catalog and the graph of reference frames: rigid and affine edges, time-dependent edges, piecewise and two-vector reference frames, trajectories, per-instant caches, accuracy along a route | The runtime: one graph per engine, queried in batches | Open (11.1) | 4.4 |
| Curvilinear maps and warps (non-rigid edges) | Built-in kinds in the runtime's graph on the CPU after CS-1827; application functions and every GPU form stay with the viewer | Open (11.3) | 4.5 |
| Anchors and placements (CS-1518's graph of nodes) | The world's transform table stays 2.0's; the runtime places the reference frames anchors are bound to, once a tick, in one batch | Design | 4.6 |
| Render roots, float32 view math, GPU splits, anchor eyes, rigs, curvilinear GPU kernels | Each viewer | Design | 4.7 |

The one-line answer: **put the reference frames, time, Earth orientation and ephemerides in the runtime as one graph, keep it on the caller's thread, and ask it one batched question a tick ("place these reference frames in this root at this time"), never one call per transform.** Measured in Dyno (section 6): batched, the crossing adds nothing over the same work in TypeScript from 16 anchors a tick; at one anchor the batch costs more than its TypeScript twin. Today's path does more work per anchor, so the measured ratio against it is an upper bound on what a runtime graph saves, not a forecast. One call per anchor costs 2 to 3 times the batch from 16 anchors a tick. A worker's round trip costs over a hundred times the in-place batch's whole tick at one anchor, and a tick of latency, which a camera can't take.

## 2. The setting

### 2.1 Why share the graph

- **Results must agree across viewers.** A satellite drawn 30 m apart in two viewers, a site placed with two different Earth orientation models, or a time converted with two leap-second tables are what users see when two engines compute the same thing two ways. 1.x converts ICRF to Earth-fixed by IAU 2006 XYS tables and falls back to TEME with UTC "as an approximation of UT1" when they aren't loaded (`cesium-runtime-shared-math.md`, section 6.2, citing 1.x's `CelestialFrameTransforms.js:100`); Cesium Native has no inertial reference frames at all (the same section). 2.0's `@cesium/frames` states its accuracy and throws past the EOP table's predictions (`packages/frames/src/itrfEdge.ts:14-16`, _checked_).
- **The runtime will hold half of it anyway.** CS-1824 puts IAU 2006/2000A, the EOP, leap seconds and the series in the runtime for the time side channel (CS-1828). A second copy in 2.0's TypeScript is the drift CS-1821's vector records exist to catch.
- **It costs most to write and test three times.** `@cesium/frames` is 13,176 lines of TypeScript in `src/` and `@cesium/time` 2,439 (`wc -l`, _checked_), with ERFA's ports, an SPK reader, a two-vector solver, piecewise reference frames, trajectories (CCSDS OEM) and an accuracy composer.

### 2.2 What makes the move hard

- **The graph is read every tick.** The camera layer places every anchor of every view through the world's resolver each tick: one `resolve(frame, root, seconds, out)` per anchor (`packages/core/src/camera/CameraLayer.ts:794`, _checked_). A crossing per call is what CS-1821's answer avoided for per-call math.
- **Curvilinear maps are application code.** An application's curvilinear function is restricted plain JavaScript, parsed (not evaluated) into the IR that 2.0's compiler differentiates and emits as WGSL (`transform-graph.md`, decided 2026-11-11). Its CPU path is the JavaScript function itself. The runtime can't run it without an IR interpreter of its own, and its GPU half is shader code that crosses to no other renderer (CS-1778).
- **The render side is per view and on the GPU.** Anchor eyes, df64 splits, the cull kernel's relative matrices and the curvilinear center pass (`transform-graph.md`, "The df64 center pass") are 2.0's renderer, not a shared library.

## 3. 2.0 today

_Exists_, _checked_ on this commit:

- **`@cesium/time`** (`packages/time/src`): `Instant` (TT, TDB, UTC by a leap-second table), `LeapSeconds` with a built-in table and an expiry (`leapSeconds.ts`), TDB − TT from ERFA's `eraDtdb` (`erfa/dtdb.ts`), the analytic Sun and Moon (`sun.ts`, `moon.ts`) and `icrfToFixed`, the analytic Earth rotation (`celestial.ts`).
- **`@cesium/frames`** (`packages/frames/src`):
  - **The catalog** (`catalog.ts`): ICRF, HCRS, GCRF, EARTH_ICRF, EME2000, MOON_ICRF, ITRF, MOON_ME and MOON_PA, built on first ask, each at `"analytic"` (stand-ins, no data) or `"precise"` (DE440, the lunar PCK, IAU 2006/2000A and the EOP), with the stand-in's accuracy stated while data loads.
  - **Earth orientation** (`itrfEdge.ts`, `time/earthOrientation.ts`, `time/eop.ts`, `time/erfa/`: the bias, fundamental arguments, the X, Y and s series, 1,614 lines in `time/erfa/`).
  - **Ephemerides** (`ephemeris/`: a DAF and SPK reader, Chebyshev evaluation, the store's packs and their roles, 1,377 lines).
  - **The graph:** `Frame` with one cached matrix per instant (`Frame.ts`, `frameTransform` walks to the common ancestor, inverts and multiplies), constant, two-vector (`twoVector.ts`), piecewise (`piecewise.ts`) and curvilinear and switch reference frames (`curvilinearFrame.ts`); trajectories (`trajectory/`); motion (`motion.ts`); accuracy along a route (`pointAccuracy.ts`, `frameAccuracy.ts`, `covariance.ts`).
  - **The resolver** (`resolver.ts`, 955 lines): the camera layer's `FrameResolver` over the catalog: anchors bound to reference frames, routes with curvilinear steps, motion, accuracy, revisions, stand-in warnings.
- **The transform graph's compiler** (`packages/core/src/transform/`, 11,016 lines): the IR, autodiff, routes, WGSL emission, the df64 center pass, Taylor bounds.
- **The world's transform table** (`packages/core/src/scene/World.ts`): anchors and transforms composed in float64; CS-1518's placement graph builds on it.
- **Agreement already checked:** the data tests compare GCRF to ITRF with plan 1's fixtures to 10⁻¹¹ in each matrix entry, and ICRF to MOON_ME and MOON_PA to 10⁻¹² (`test/data/frameTree.test.ts:79-119`); TDB − TT matches pyerfa within 10⁻⁹ s (`test/erfa.test.ts:6-9`).

## 4. What moves, piece by piece

### 4.1 Time scales and leap seconds

- **Moves:** the conversions between UTC, TAI, TT, TDB and UT1 (with the EOP's UT1 − UTC), the leap-second table and its expiry, Julian dates split in two parts as ERFA keeps them. They are small, pure and needed by every other part of the graph, and by the time side channel (CS-1804) whatever else is decided.
- **Stays:** `@cesium/time`'s `Instant` as a TypeScript value type, `Clock`, `Interval` and formatting. An `Instant` holds one float64, TT seconds past J2000 (`packages/time/src/Instant.ts:24-36`, _checked_), and crosses as that one float64, never as an object. `jdTt()`'s two-part Julian date adds no precision to it; it is only the form ERFA-style calls take, and the runtime makes it on its side where it needs it. _Design._
- **Whether `@cesium/time`'s conversions call the runtime** (`Instant.fromUtc` and the rest) or stay in TypeScript, checked against the runtime by a vector record: _Open (11.1)_. Calling it gives `@cesium/time` a dependency on the runtime's module, and a synchronous `Instant.fromUtc` would then need the module loaded first (section 11.1's costs).
- **The built-in table:** the runtime embeds the leap-second table (CS-1824), as `LeapSeconds.builtIn()` does today. Past its expiry, the graph keeps today's behavior: it answers and warns, naming the expiry and that a newly announced leap second would be missed (`packages/frames/src/ephemeris/frameRoles.ts:25-31` and `:323-328`, `leapSecondsExpired`, _checked_). Only CS-1828's time side channel refuses, under CS-1824's answer. Whether the graph should refuse too is not decided here (section 14).

### 4.2 Earth orientation

- **Moves:** IAU 2006/2000A (the bias, precession and nutation through X, Y and s), the Earth rotation angle, polar motion, the EOP table with its interpolation, its prediction span and refusal, and the stated accuracy (`orientationSigma.ts`). CS-1824 decided the port and the embedding; CS-1828 builds it for the time side channel.
- **Where in the runtime:** in a frames crate of its own (`cesium-frames`, beside `cesium-math`, depending on it), not inside the time side channel's crate, so the graph (4.4), the side channel and any job share one copy. _Design._ This is a note for CS-1828 (section 12.2).
- **The table:** embedded, refreshed at each runtime release (CS-1824). Section 5.3 says how a host passes a newer one.

### 4.3 Ephemerides and the Moon's orientation

- **Moves:** the SPK and binary PCK readers (DAF), Chebyshev evaluation, the Earth-Moon and Sun positions, the Moon's principal-axis and mean-Earth orientation, and the analytic stand-ins. They parse a binary format, so they are a reader under CS-1792: battle-tested crate or port, reviewed, bounded on hostile input. A port of 2.0's 1,377 lines is the likely path; no crate is named here.
- **The data is the question.** CS-1824 embedded Earth orientation, leap seconds and the series, and said nothing of ephemerides. The owner's earlier ruling on reference data (`docs/design/reference-data.md`, 2026-11-08, _checked_) puts them in a separate optional data package with its own NOTICE, makes the ephemeris a provider's choice, and has legal confirm before shipping. The engine's own 2000 to 2050 packs are 2.84 MB in all, against `de440s.bsp`'s 32.7 MB and the Moon orientation kernel's 12.9 MB (`docs/design/reference-data.md`, "Sizes", _checked_). Embedding them would make them most of the module; leaving them out leaves each host to fetch them. Decision 11.2.
- **Built (CS-1928):** the readers, Chebyshev evaluation, the Sun, the Earth and the Moon, and the Moon's orientation are in `cesium-frames`' `src/ephemeris/`, ported from 2.0 with no crate, every answer naming its ephemeris; decision 11.2 was answered B (CS-1925) and the default package's format SPK and PCK excerpts (CS-1940 A), which `src/ephemeris/excerpt.rs` writes. The crate's README says how. The analytic stand-ins aren't ported yet: they are `@cesium/time`'s, and come with the graph (item 3).

### 4.4 The catalog and the graph of reference frames

- **Moves:** the catalog's names and edges; a host's reference frames (constant, sampled, piecewise, two-vector, a trajectory's local reference frames); each edge's time dependence and its per-instant cache; revisions that go up when an edge's inputs change, never with time alone; routes between any two reference frames; motion (velocity and angular velocity); accuracy along a route with its confidence, shared sources and lever arms. All exact on the CPU, in float64.
- **One graph per engine,** on the caller's thread (section 5.2). The graph lives in the module's memory; 2.0 holds handles (an index and a generation) and never a copy of the graph.
- **Errors are values.** "Outside the data", "past the EOP's predictions", "loading", "a two-vector reference frame is degenerate" cross as a status and a reason per row, which `@cesium/frames` maps onto today's `FrameUnavailableError`, `TwoVectorDegenerateError` and `PiecewiseJumpError`. No panic crosses (CS-1781).
- **Stand-ins stay a rule of the graph,** not of a viewer: a reference frame asked at `"precise"` before its data arrives runs on its analytic stand-in and states the stand-in's accuracy, as `catalog.ts` does today.

### 4.5 Curvilinear maps and warps

`transform-graph.md` puts curvilinear edges in the same graph as affine ones, and `cesium-runtime-shared-math.md` (section 9.6) kept the transform graph 2.0's because its GPU half is shader code. CS-1880 asks for "warps as non-rigid edges, exact on the CPU". The parts split cleanly:

- **The CPU evaluation of built-in curvilinear kinds** (geographic to geocentric, Web Mercator, transverse Mercator, Lambert conformal conic, vertical exaggeration, height offset, flattening) is declarative: a kind and its parameters. CS-1827 puts the closed-form projections in the runtime anyway. So the runtime's graph can carry them as non-rigid edges, evaluated in float64 with their Jacobians, and answer picks, measurements and accuracy through them for every viewer.
- **Application functions** (restricted plain JavaScript, parsed to 2.0's IR) stay in the viewer that defined them. The runtime's graph holds such an edge as a viewer's edge: a node with a parent and an id, which a route returns as a step for the viewer to evaluate.
- **Every GPU form stays 2.0's:** the IR, autodiff for WGSL, the fused route functions, the df64 center pass, tessellation. CS-1778 and CS-1793 keep shader code out of the runtime.
- Whether the runtime's graph carries non-rigid edges at all, and when, is decision 11.3.

### 4.6 Anchors and placements

CS-1518's design keeps the world's transform table (anchors, transforms, later groups) as the host's placement graph, composed in float64 when a node changes (`placement-graph.md`, "The design in one page"). That table is the renderer's: one per world, with GPU tables, anchor slots and per-view eyes. It stays 2.0's. _Design._

What the runtime's graph gives it:

- **An anchor's binding:** an anchor bound to a reference frame (`FramesResolver.bindAnchor`, today) is bound to a handle in the runtime's graph.
- **Each tick, one batch:** the camera layer asks the runtime for every bound anchor's place in each distinct render root at the tick's time, in one call (section 5.4), and composes the world's table on top as today.
- **The session's rows:** CS-1518 has the engine post "a view's rows per anchor" to CS-1649's session each tick (its eye and axes in each anchor, and the anchor's rigid place in its body's fixed reference frame). The engine computes them from that same batch, so the session needs no graph of its own.

### 4.7 What stays in each viewer

- **Render roots and re-rooting** (the camera layer's choice of a view's root), **rigs**, and the `NotRigidError` rule.
- **Float32 view math** and anything per draw: anchor eyes (`scene/anchorEyes.ts`), the view's shading axes, df64 and high/low splits (`math/transforms.ts`'s `splitDf64`), the cull kernel's relative matrices.
- **The world's transform table** (section 4.6) and its revisions.
- **Per-call math** under CS-1821's answer: a pick's ray against the ellipsoid, the camera's own math, `streaming/volumes.ts`.
- **Curvilinear GPU kernels and application curvilinear functions** (section 4.5).
- **Anything per tick that would cost a crossing per item.** The rule: a viewer crosses once per tick per question, with every row of that question in one batch (section 5.4).

## 5. The boundary

### 5.1 What crosses

Three kinds of traffic, as plain data in typed arrays, one versioned payload format each (CS-1779's rule; pre-release, so the formats are this note's calls):

| Kind | How often | What | As |
| --- | --- | --- | --- |
| Graph edits | When the scene changes | Add, remove or change a reference frame: its parent, its kind (constant, sampled, piecewise, two-vector, trajectory, a built-in curvilinear kind, a viewer's edge), its parameters and samples, its stated accuracy; bind data (a newer EOP table, ephemeris packs) | One call per edit, or a batch of edits; samples as `Float64Array` columns; returns a handle (index and generation) or a status |
| Tick queries | Once a tick, per question | Place a list of reference frames in a root at a time: a matrix each (16 float64), with a status and a revision per row; optionally their motion; routes for the few anchors whose routes cross a curvilinear edge | One call: a handle column in, a matrix column and a status column out |
| Batched transforms | On demand | Carry N points (or N matrices) from one reference frame to another at one time, or at N times (a trajectory sampled for a mesh); accuracy for N points | One call per batch; columns in and out |

The graph's state never crosses per tick: only handles, times and answers.

### 5.2 On which thread

- **A. The caller's thread, in place** (recommended). One instance of the module per engine, on the engine's thread (the main thread, or the engine's worker in worker mode), called synchronously, one batch per tick. No latency: the camera places anchors at the tick's time, on the tick. Section 6 measures the batch as adding nothing over the same work in TypeScript from 16 anchors a tick. Its costs (a second module instance beside the session's worker, the globe-only bundle, a synchronous `Instant`) are listed under decision 11.1. A native host calls the same exports in place through the C interface (CS-1781), one thread at a time.
- **B. In CS-1649's session's worker.** The session would compute anchor rows itself, but the camera layer needs placements on the engine's thread before it draws: a round trip a tick (section 6: over a hundred times the in-place batch's whole tick at one anchor), and answers a tick late, which a camera following a moving object can't take. Refused for placements; it would suit only work that already lags a tick.
- **C. Both, mirrored.** The graph's edits sent to two instances. It doubles every edit and adds a way for the two to disagree. Not needed: the session gets its rows from the engine (section 4.6), and jobs that need only the catalog (CS-1828's inertial conversion) link the frames crate with its embedded tables and need no host graph.

Jobs (CS-1828's conversion, a decoded tile's origin, the client tiler) link the same crates and run on the pool, as every runtime job does. They see the catalog and the embedded tables, not the host's graph: a job that needs a host's reference frame takes its matrix or its samples in its payload. _Design._

### 5.3 Who owns the tables

- **Earth orientation, leap seconds and the series:** embedded in the runtime, refreshed each release (CS-1824, _decided_). Each answer that used them names the snapshot (its date) in its status row, so a viewer can say which.
- **A newer table from the host:** a graph edit binds a newer EOP or leap-second table, given as bytes the host fetched (the runtime does no I/O, CS-1457's section 4.4). The runtime parses it under CS-1792's rules, checks it against the embedded one where they overlap, and refuses one older than the embedded snapshot. _Design._
- **Ephemerides:** decision 11.2.
- **Memory:** the graph and its tables live in the module's memory, counted in a stats record the host reads. Inputs are borrowed for a call; answers are written into a column the host reads before its next call (the harness reads them through a view, section 6.1).

### 5.4 One crossing a tick

The camera layer's per-tick work today is a loop of `resolve` calls, one per anchor per view (section 2.2). Under A it becomes:

1. **Gather:** for each distinct render root among the views (usually one), the handles of the reference frames that the world's anchors are bound to. The list changes when a binding or a root changes, not per tick, so it is kept in the module's memory between ticks.
2. **One call:** `place(listId, root, tt)`, with `tt` the `Instant`'s one float64, writing a matrix, a status and a revision per row into the output column.
3. **Read in place:** the camera layer reads each anchor's 16 values from the module's memory and composes the world's table on top. A row whose revision and time haven't changed is skipped, as `routeRevision` lets the camera layer skip today.
4. **Routes that cross a curvilinear edge** are the rare case: a second batched call returns each such route's steps (affine matrices and curvilinear steps with their parameters), and a viewer's edge (section 4.5) is evaluated by the viewer.

Picks, measurements and accuracy statements are not per tick: they cross once per question, batched where a question has many points.

## 6. What the crossing costs

### 6.1 The harness

No harness measured a synchronous call into the runtime's WebAssembly (`cesium-runtime-shared-math.md`, section 10.1: the only one, `stylingRuntime`, measures a worker's round trip). So this item built the smallest one, run through Dyno:

- **The page:** `bench/framesCrossing.html` (`npx @cesium/dyno lab framesCrossing`; Dyno's Lab lists it as "Crossing into cesium-runtime"), with its worker `bench/framesCrossingWorker.ts`.
- **The module:** `crossing_wasm`, an example in the runtime's math crate (`cesium-runtime/crates/math/examples/crossing_wasm.rs`), built with the release profile the shipped module uses (size-optimized, `opt-level = "z"`). It isn't shipped or committed; the harness says how to build it when it's missing.
- **The work:** each tick places N anchors (N = 1, 16, 256 and 4,096), each an east-north-up reference frame on WGS84 (the math crate's, ported from 2.0's), in an inertial render root at the tick's scene time. Placing one is one 4×4 product with a rotation by the Earth rotation angle, made once per time, as `Frame` keeps one matrix per instant. It is a stand-in on both sides: the crossing is measured, not a model of Earth orientation.
- **The arms:**
  - _today's frames_: `@cesium/frames` at analytic precision, each anchor a constant child of ITRF carried to GCRF by `frameTransform`, one call per anchor (ITRF's edge cached per instant);
  - _the kernel in TypeScript_: the module's work written in TypeScript, to tell the crossing from the arithmetic;
  - _WebAssembly per call_: one call per anchor, its 16 values copied out;
  - _WebAssembly batch_: one call a tick, copied out, and the same read in place;
  - _a worker's round trip_: the batch on a worker, as in CS-1649's session, one message there and the matrices transferred back each tick;
  - _an empty call_, the floor of a crossing;
  - _points_: P points (1 to 65,536) carried in one call, in TypeScript and through the module, copied in and out.
- **Agreement:** before timing, the module and its TypeScript twin place 4,096 anchors at one time and the page fails if they differ by more than 10⁻¹⁵ in a rotation entry or 10⁻⁸ m in a translation.
- **What it doesn't measure:**
  - **The same work against today's path.** Today's path walks to the common ancestor, inverts and multiplies for each anchor. The stand-in does one product, with no handle lookup, no route, and no status or revision columns. So the module's arms against _today's frames_ compare different work; only the arms against _the kernel in TypeScript_ compare the same work. A runtime graph that does what today's path does per anchor would cost more than the stand-in, so the ratio against today's path is an upper bound on what it saves, not a forecast. Item 5 (section 12.1) adds an arm that calls the real graph's batched `place()` with its status and revision columns.
  - The C interface (a native host), another browser or machine, cross-origin isolation (the runs read `crossOriginIsolated: false`, so the page's clock is coarse and each sample is made long enough for it), and the real IAU 2006/2000A edge.

### 6.2 What it found

Run `2026-12-05T10-32-28-150Z-apple-metal-3` (Apple M2; the run records Microsoft Edge 158, headless), measured through `dyno measure start lab framesCrossing` once the machine was quiet. The harness was at `99bef9aaff`: that comes from the executor, who started the measurement at that commit, since neither the run file nor the measurement record holds a commit. Ratios are medians of nine samples per arm, per anchor placed (per point carried, per call for the empty call). Section 6.3 compares it with an earlier run on a busy machine:

- **Today's path is the slow one.** At 256 anchors a tick and more, today's `frameTransform` per anchor costs about 6 to 7 times the TypeScript kernel, which places the same anchors with less work: today's path walks to the common ancestor, inverts and multiplies for each anchor, where the kernel does one product.
- **One call per anchor** costs about 1.3 to 1.4 times the TypeScript kernel at 16 anchors and more, and about a fifth of today's path.
- **One batch a tick,** from 16 anchors a tick, costs less than the TypeScript kernel, about half at 256 anchors and more (the module's arithmetic is faster than V8's here): batched, the crossing adds nothing over the same work in TypeScript. At one anchor the batch costs more than the TypeScript kernel (below). Against today's path it costs about a thirteenth at 256 and 4,096 anchors, but that compares different work (section 6.1), so it is an upper bound on what a runtime graph saves, not a forecast. Reading the answers in place instead of copying them out saves about another tenth to a fifth.
- **One call per anchor against the batch:** 2 to 3 times the batch from 16 anchors a tick, rising with N.
- **The floor of a crossing,** an empty call, is about a fifth of one batched anchor's cost: the crossing itself is cheap; what costs is the work done once per call (finding the anchor, copying 16 values out) when there are many calls.
- **At one anchor a tick,** per-tick work (making the rotation, an `Instant`) dominates: one call into the module, batched or not, costs about 1.6 to 1.7 times the TypeScript kernel, and still under a third of today's path.
- **A worker's round trip** costs well over a hundred times the in-place batch's whole tick at one anchor, and its spread across samples was the widest of any arm. At 4,096 anchors its cost per anchor is about twice the batch's, but the answers arrive a tick late.
- **Points:** up to 16 points a call, TypeScript is faster; from 256 points a call, the module carries each point in about three fifths to two thirds of TypeScript's time, copies in and out included.
- **Agreement:** the module and its TypeScript twin gave the same bits for all 4,096 anchors at the time checked. That is agreement at one time, for a stand-in using one sine and one cosine; it is no claim about the real edge (section 7).

### 6.3 The run on a busy machine

Run `2026-12-05T09-19-38-780Z-apple-metal-3`, a `dyno lab framesCrossing` run of the harness at `b6efead55b` (again the executor's record, not the run file's; 64 worker round trips a sample, raised to 256 after it), went ahead while other work ran: Dyno's foreground CPU was above its quiet bar. Its figures are slower across the board, but every ratio in section 6.2 holds in it to within the rounding used there, except the worker arm, whose spread was wider. Two runs agreeing on a ratio is precision of the ratio, not accuracy: both ran on one machine, one browser and one build.

### 6.4 What the measurements decide

- **The batch makes A affordable, and says no more than that.** Batched, the crossing adds nothing over the same work in TypeScript from 16 anchors a tick. Today's path does more work per anchor, so the measured ratio against it is an upper bound on what a runtime graph saves, not a forecast: a real graph's batch pays for the walk, the handle lookup and the status and revision columns that the stand-in leaves out. One call per anchor costs 2 to 3 times the batch from 16 anchors a tick; section 5.4's one-crossing rule holds.
- **B is refused on latency, not only cost.** The worker's round trip is the dominant cost at small N, and the answers lag a tick.
- **Point batches** (a trajectory sampled for a mesh, a pick's many points, CS-1827's reprojection) cross once per batch of at least a few hundred points; single points stay in each viewer's own math (CS-1821).

## 7. Accuracy and agreement

### 7.1 What is checked against what

- **Vector records, as CS-1825's:** the runtime writes inputs and its outputs to a record in its crate (`vectors/frames.txt`, _design_); a Rust test checks the native build, `scripts/math-vectors.mjs`'s pattern checks the WebAssembly build, and a 2.0 test (`test/runtimeFramesRecord.test.ts`, _design_) checks today's `@cesium/frames` against the record, failing by function and input. Until `@cesium/frames` gives way, its TypeScript is checked on every change; after, the record checks the runtime against its own past.
- **Against outside references, kept as today's:** GCRF to ITRF against plan 1's fixtures to 10⁻¹¹ per matrix entry and ICRF to MOON_ME and MOON_PA to 10⁻¹² (`test/data/frameTree.test.ts`), TDB − TT against pyerfa to 10⁻⁹ s (`test/erfa.test.ts`). The same fixtures run against the runtime's crate. CS-597's evidence suite adds high-precision ground truth and public test data (IERS's, NGS's) as it lands; this note uses it and doesn't design it.

### 7.2 Bit for bit, or within a stated bound

| What | Between the runtime's native and WebAssembly builds | Between the runtime and today's `@cesium/frames` |
| --- | --- | --- |
| Constant and affine edges, products, inverses, composition | Bit for bit at the recorded vectors (only `+ - * /` and `sqrt`; checked for arm64 and wasm32 as CS-1825 checks them) | Bit for bit, where the runtime keeps 2.0's order of operations |
| Edges with transcendentals (Earth rotation angle, X, Y and s series, nutation, two-vector reference frames' normalization, Chebyshev with angles) | Bit for bit at the recorded vectors, through pxfm (CS-1414) | Within a bound: 2.0 takes `Math.sin` and the rest from V8. A rotation entry within a few units in the last place; a position at the Earth's radius within about 10⁻⁸ m; an ITRF matrix entry within 10⁻¹⁵ (_design_; each bound is set from the record's measured spread and stated in the test) |
| Sums of long series (IAU 2006/2000A) | As above | Within the same bound, or bit for bit if the port keeps the series' order of summation; the record says which |
| Accuracy statements (σ in meters or radians) | Bit for bit | Within 10⁻⁶ relative: they are reported to a few significant figures |

Agreement says nothing of accuracy: both sides can share an error. Accuracy is stated against the outside references above, and per edge as `frameAccuracy.ts` states it today; the runtime keeps every stated accuracy and claims no more than its inputs support.

## 8. Migration: the order of the move

CS-1649's 10.6 A pattern: build each part in the runtime once, check it against today's TypeScript as its oracle, and let the TypeScript give way when its checks pass, so nothing is built twice.

1. **Time scales and leap seconds** in a frames crate (`cesium-frames`), with a vector record `@cesium/time` is checked against. Whether `@cesium/time`'s conversions call the runtime after step 6 is decision 11.1; until then they are the oracle.
2. **Earth orientation** in the same crate, by CS-1828 (amended, section 12.2): the time side channel uses it first, so it is built once, for both.
3. **Ephemerides and the Moon's orientation** in the same crate, under decision 11.2's data rule.
4. **The graph:** the catalog, host reference frames, caches, revisions, routes, motion, accuracy, with the batched queries of section 5. Checked against `@cesium/frames` by the record and by today's data tests.
5. **The exports:** the WebAssembly module's and the C interface's (CS-1781) graph exports, the same functions through both.
6. **`@cesium/frames` over the runtime:** `Frame` becomes a handle; the catalog, the resolver and the camera layer's tick call the runtime in batches; `@cesium/frames`' own edges, ERFA ports and SPK reader give way once the records and the data tests pass on the runtime and a Dyno run of the harness and of the frames scenes shows no regression beyond Dyno's noise band, with run IDs.
7. **Built-in curvilinear kinds** in the runtime's graph, after CS-1827, if decision 11.3 says so.

Steps 1 to 3 add no TypeScript. Step 6 removes it. No step writes a stopgap in TypeScript that a later step replaces.

## 9. What a second viewer gets

- **CesiumJS 1.x, after CS-1439** (CS-1791: 1.x is the second viewer): 1.x already loads the runtime's WebAssembly package for styling (CS-1439's design). With the graph, its `Transforms.computeIcrfToFixedMatrix` and `JulianDate`'s leap seconds can be answered by the runtime: IAU 2006/2000A with the EOP instead of its XYS tables and the TEME fallback, the same answer 2.0 gives. 1.x's `ReferenceFrame.INERTIAL` positions (CZML) come through the time side channel already converted (CS-1824). How 1.x adopts it is CS-1439's and the 1.x team's; this note offers it.
- **A native host** (CS-1786's milestone, Cesium Native's parallel project): today Native has no inertial reference frames, no time scales and no ephemerides (`cesium-runtime-shared-math.md`, section 6.2). Through the C interface it gets all of them, with the same batched tick query. Its crossing is an in-process call; its cost is can't tell until a native harness exists (the same note, section 10.3), and this note's harness doesn't measure it.
- **What both get that 2.0 has today:** stated accuracy per edge and along a route, stand-ins that say so, refusal past the data, and revisions that change only when inputs change.

## 10. Calls this note makes (reversible)

Under the pre-release rule, these are interface and design calls, cheap to change before a release stabilizes them:

- The graph's state lives in the module; viewers hold handles (index and generation).
- Payloads: handle columns in, `Float64Array` matrix columns out, a status and a revision column per row; an `Instant` crosses as its one float64 (TT seconds past J2000); the runtime makes ERFA's two-part Julian date where it needs one.
- One frames crate, `cesium-frames`, beside `cesium-math`, for time, Earth orientation, ephemerides and the graph (a working name).
- The harness's module is a bench example, built and not committed; its results stay in the store.

## 11. Decisions for the owner

Architecture direction only. Each is written so the main session can file it as it stands: kind `decision`, `decider: owner`, project CS-1648. Each was checked with `hitld rights who` and `hitld precedent match` on 2026-12-05: the decider is the owner on the basis each names, with no precedent candidates.

### 11.1 Does the reference-frame graph itself move into the runtime, with @cesium/frames as a thin layer over it?

**Question.** CS-1824 already moves Earth orientation and leap seconds into the runtime. Should the rest of the graph follow (the catalog, host reference frames, routes, motion, accuracy), queried once a tick in a batch on the caller's thread, with `@cesium/frames` becoming a thin layer over it? And do `@cesium/time`'s conversions call the runtime too, or stay in TypeScript? Basis: blast radius (it moves 2.0's frames and time packages and the camera layer's tick onto the runtime, and sets what every viewer's reference frames are). Source: this note, sections 4.1, 4.4, 5 and 6.

**Options and their costs:**

- A. The whole graph in the runtime, on the caller's thread, one batched query a tick; `@cesium/frames` a thin layer; its TypeScript gives way per section 8, step 6. Costs:
  - (a) A second module instance on the engine's thread, beside the one in CS-1649's session worker (and the pool's). Each instance carries CS-1824's embedded Earth orientation data. That costs memory per instance, a compile, and an async start before the first tick can place anchors; today `@cesium/frames` places them synchronously from the first tick.
  - (b) The globe-only bundle. `test/importBoundary.test.ts:1395` holds plan 5a's call 32: "a globe-only Viewer bundles no X, Y or s series, Earth orientation, EOP parser or ephemeris". Under A even a globe-only viewer's anchors are placed by the runtime's graph, so the module it loads must not carry those tables: they would go in a second module or a data blob loaded on first use of a precise or inertial reference frame. CS-1828 meets the same question for the module that carries the time side channel. Keeping the rule some other way, or changing it, is the owner's.
  - (c) `@cesium/time` and `@cesium/frames` gain a dependency on the runtime's module (`@cesium/runtime-wasm`, today only a dev dependency of `@cesium/core`). `Instant.fromUtc` is synchronous; if `@cesium/time`'s conversions call the runtime, it would need the module loaded first.
  - (d) The camera layer's tick and 13,176 lines of `@cesium/frames` move, and the measured saving against today's path is an upper bound, not a forecast (section 6.4).
- B. Only the tables and the edges' evaluation in the runtime (time, Earth orientation, ephemerides): `@cesium/frames` keeps the graph in TypeScript and asks the runtime for the catalog's time-dependent edges once a tick in one batch. Costs: the engine's thread still holds a module instance (as A's (a)), but only once a precise or inertial reference frame is asked for, so the globe-only rule holds as today; each other viewer writes routes, accuracy and host reference frames again; two languages split one graph.
- C. CS-1821's pattern: the runtime holds its own graph for its jobs and other viewers; 2.0 keeps its whole TypeScript graph, checked against the runtime by a vector record. Costs: two graphs, every change made twice, and a record to hold them together; 2.0's packages gain no dependency, and the globe-only rule and the synchronous `Instant` stay as today.

**Recommended:** A, with its costs met as proposals for the owner, not settled here: the tables loaded on first precise or inertial use (b), as CS-1828 must anyway; `@cesium/time`'s conversions kept in TypeScript, checked against the runtime by item 1's record, until the module is loaded (c). Batched, the crossing adds nothing over the same work in TypeScript from 16 anchors a tick. Today's path does more work per anchor, so the measured ratio is an upper bound on what a runtime graph saves, not a forecast (section 6). Other viewers get the whole graph, not only its tables, and nothing is written twice. B shares the tables but leaves routes, accuracy and host reference frames to be written again by each viewer. C keeps two graphs and a record to hold them together.

### 11.2 Where do the runtime's ephemerides come from?

**Question.** CS-1824 embeds Earth orientation, leap seconds and the series in the runtime. Ephemerides (DE440's Earth, Moon and Sun, and the Moon's orientation) aren't covered. The engine's own 2000 to 2050 packs are 2.84 MB in all; the full kernels are tens of megabytes. Are they embedded in the module, shipped beside it, or supplied by the host? Basis: budget, a public commitment and conflicting evidence (module size for every viewer, which data every viewer ships under which license, and two rulings that pull different ways). Source: this note, sections 4.3 and 5.3.

**Two rulings bear on it, and the owner should see both:**

- **2026-11-08** (`docs/design/reference-data.md`, _checked_): reference data ships as a separate optional data package with its own NOTICE, not in the main package, so the Apache 2.0 core takes on no third-party data duties; which ephemeris to use is a provider's choice, not a constant; legal confirms the license reading before shipping. NAIF's rules allow redistribution of unmodified kernels, and an excerpted kernel counts as modified, with an attribution naming whoever last changed it. Air-gapped use can't download data at runtime, so the data should be available bundled.
- **2026-12-05** (CS-1824, _checked_): "embed everything": Earth orientation, leap seconds and the series embedded in the runtime and refreshed each release, so every viewer is consistent. It names no ephemeris, but it put in the module data that the 2026-11-08 shape had placed in the separate package.

**Options, with license, NOTICE, legal gate and costs:**

- A. Embedded in the module: the 2000 to 2050 packs, refreshed each release, like the EOP.
  - License and NOTICE: the packs are excerpts of DE440 and the lunar orientation kernel, so modified kernels whose attribution names Cesium as the last to change them. The runtime's Apache 2.0 package (`cesium-runtime/wasm/package.json`) then carries third-party data and its NOTICE, which the 2026-11-08 shape keeps out of the core. Legal confirms before the module ships.
  - Costs: the packs would be most of the module, paid by every viewer, a globe-only one included (against section 11.1's bundle rule); the ephemeris is the runtime's choice per release, not a provider's.
- B. The 2026-11-08 shape: the engine's packs as a separate optional data package per runtime release, with its own NOTICE, which the runtime knows by hash as its default; a host may bind another ephemeris instead (the provider's choice), and every answer names the ephemeris it used. The analytic stand-ins are embedded and state their accuracy until data arrives.
  - License and NOTICE: the same excerpts as A, so modified kernels attributed to Cesium as the last to change them, but the NOTICE travels with the data package, not the Apache 2.0 module. Legal confirms before the data package ships.
  - Costs: a second file to host and serve each release; the host fetches it, since the runtime does no I/O (CS-1457's section 4.4); air-gapped hosts must ship it themselves. Viewers agree when they use the default, not when a provider binds another ephemeris.
- C. Supplied by the host from its own store, as `@cesium/frames` does today (`scripts/frameData.mjs` downloads them into a store outside the repository), with any span; the runtime ships no ephemeris data and pins nothing.
  - License and NOTICE: the runtime ships none, so carries no NOTICE for it; the duties fall on whoever ships the kernels. Legal's gate applies only if Cesium ships a data package.
  - Costs: each host finds, hosts and refreshes kernels; viewers agree only by chance; no default for a host that has none.

**Recommended:** B, changed from this note's first draft. That draft's B pinned one ephemeris per release, which made the ephemeris the runtime's choice and so went against the 2026-11-08 ruling that it is the provider's. B now follows that ruling: the default file is the separate optional data package with its own NOTICE, and the hash pins the default, not the choice. It keeps CS-1824's consistency for every viewer that takes the default, a globe-only application never loads it, and the module stays small. The note follows 2026-11-08 over CS-1824 here because 2026-11-08 names ephemerides and CS-1824 doesn't. If the owner meant "embed everything" to reach ephemerides, A is the answer, and the 2026-11-08 shape changes with it. A makes every viewer pay the bytes and puts third-party data in the core; C gives up the default that CS-1824's consistency asks for.

### 11.3 Does the runtime's graph carry non-rigid edges?

**Question.** CS-1880 asks for warps as non-rigid edges, exact on the CPU, in the graph. Built-in curvilinear kinds are declarative and CS-1827 puts the projections in the runtime anyway; application curvilinear functions are 2.0's JavaScript parsed to its IR, and every GPU form is shader code (CS-1778). How far does the runtime's graph go? Basis: blast radius and novelty (it decides whether `transform-graph.md`'s one graph spans the runtime and 2.0, and no precedent covers a viewer-evaluated edge). Source: this note, section 4.5.

**Options and their costs:**

- A. Rigid and affine edges only; curvilinear maps stay wholly 2.0's, layered over the runtime's graph. Costs: each viewer that wants picks, measurements and accuracy through the built-in maps writes them again.
- B. A, then the built-in curvilinear kinds as non-rigid edges evaluated on the CPU in the runtime after CS-1827, with their Jacobians and accuracy; an application's function stays a viewer's edge, which a route returns as a step for its viewer; every GPU form stays 2.0's. Costs: a route answer that isn't always a matrix (section 5.4, step 4); each kind's Jacobian and accuracy ported and checked against 2.0's CPU forms (item 6); it waits on CS-1827.
- C. B, and the runtime takes application functions too, through an IR of its own. Costs: a second compiler or interpreter for 2.0's JavaScript subset in the runtime, kept in step with 2.0's IR, and a new parser of untrusted input under CS-1792.

**Recommended:** B. Every viewer gets picks, measurements and accuracy through the built-in maps from one implementation, with no shader code in the runtime; application functions stay where their language is. C puts a second compiler for 2.0's JavaScript subset in the runtime, against CS-1778's grain.

## 12. Build items

### 12.1 New items, for the main session to file

| # | Kind | Parent | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | work | CS-1648 | cesium-runtime's frames crate: time scales and the leap-second table, ported from @cesium/time, with a vector record 2.0's TypeScript is checked against | CS-1825 |
| 2 | work | CS-1648 | Ephemerides and the Moon's orientation in cesium-runtime's frames crate: the DAF, SPK and PCK readers ported from @cesium/frames under CS-1792's rules, with the data as decision 11.2 says | item 1, decision 11.2 |
| 3 | work | CS-1648 | The reference-frame graph in cesium-runtime: the catalog, host reference frames, per-instant caches, revisions, routes, motion and accuracy, with the batched tick query and point batches, checked against @cesium/frames by a vector record and the frames data tests | items 1 and 2, CS-1828, decision 11.1 |
| 4 | work | CS-1786 | The frames graph's exports through the WebAssembly module and the C interface, the same functions through both, with CS-1781's C test program placing a list of reference frames | item 3, CS-1781 |
| 5 | work | CS-1648 | @cesium/frames over cesium-runtime: reference frames as handles, the camera layer's one batched placement a tick, a `framesCrossing` arm that calls the real graph's batched `place()` with its status and revision columns, and today's TypeScript edges removed once the records, the data tests and Dyno's frames scenes and `framesCrossing` show no regression; done when the handbook's Frames entry (`handbook/src/modules.tsx`) and the Georeference tab's "Frames and placement" section (`handbook/src/tabs/georeference.tsx`) say where the graph runs | item 4, decision 11.1 |
| 6 | work | CS-1648 | Built-in curvilinear kinds as non-rigid edges in cesium-runtime's graph, evaluated on the CPU with their Jacobians, checked against 2.0's transform-graph CPU forms | item 3, CS-1827, decision 11.3 |

Item 4's parent, CS-1786, is a milestone (cesium-runtime serves hosts outside the browser); the rest go under the project CS-1648. Under decision 11.1 B, item 3 shrinks to the time-dependent catalog edges and item 5 to calling them; under C, item 5 is dropped and the record of item 3 checks 2.0's TypeScript.

### 12.2 Notes for existing items (this branch edits none of them)

- **CS-1828:** build IAU 2006/2000A and the EOP in the frames crate of item 1, not inside the time side channel's crate, so the graph uses the same copy (section 4.2). Its title also embeds leap seconds: they come from item 1 too, so there is one copy of the table. Needs item 1.
- **CS-1843** (the session's tick): no change. The anchor rows CS-1518 adds come from the engine's one batched placement (section 4.6).
- **CS-1439** (1.x as a viewer): 1.x can take its inertial-to-fixed matrices and leap seconds from the runtime's graph once item 4 lands (section 9). Offered, not asked.

## 13. Sources

- Dyno run `2026-12-05T10-32-28-150Z-apple-metal-3` (measurement `m-2026-12-05T09-20-29-458Z-23f2`, `dyno measure start lab framesCrossing`, a quiet machine, 2026-12-05), in the results store. Values not reproduced here.
- Dyno run `2026-12-05T09-19-38-780Z-apple-metal-3` (`dyno lab framesCrossing`, a busy machine, 2026-12-05), in the results store.
- No outside sources were read for this note: its outside facts are cited through `cesium-runtime-shared-math.md`'s sources (S1 to S8, read 2026-12-04).

## 14. Not decided here

- **The three decisions** of section 11.
- **The render pass graph** (the owner chose the reference-frame and transform graph).
- **CS-597's evidence suite itself:** this note uses it (section 7) and doesn't design it.
- **The session's tick format** (CS-1843's) and where selection runs (CS-1649's): this note adds nothing to the tick.
- **CS-1518's decisions** (how a public API names a node, the tileset option, where answers default): the world's transform table stays 2.0's either way.
- **How 1.x and Cesium Native adopt the graph:** CS-1439's and the parallel project's; this note offers what the runtime would give.
- **A native host's crossing cost:** can't tell until a native harness exists.
- **Any crate for ephemerides or time:** CS-1792's review decides; none is named.
- **Refusing or warning past the leap-second table's expiry in the graph:** the graph keeps today's warning and only CS-1828's time side channel refuses (section 4.1); whether the graph should refuse too is open.
- **The handbook:** nothing in it describes the runtime's part in reference frames yet; item 5 updates the handbook's Frames entry and the "Frames and placement" section when `@cesium/frames` moves.
