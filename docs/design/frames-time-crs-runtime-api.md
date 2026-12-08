# Frames, time, CRS and math as cesium-runtime's API for every viewer: the surface, the host data seam, the engine-free split, and what 1.x calls (design note, 2026-12-07)

**What this holds:** The design CS-2012 asks for, widened by the owner on 2026-12-07 to everything a host that embeds CesiumJS 1.x takes today from 2.0's `@cesium/frames`, `@cesium/time`, `@cesium/crs` and `@cesium/core` (non-rendering code only). The owner gave five directions while it was written, and answered three of its decisions (section 2, section 12). They settle who owns the JavaScript layer (the runtime's own binding), that the runtime holds only the transformation math, that the host supplies data through a seam, and that 2.0 calls the binding directly with no wrappers. So this note designs what those leave open:

- where the line falls between math in the runtime and each viewer's layer over it (section 5);
- the frames, time, CRS and math surface, in binding-neutral terms, with the JavaScript shape as the first binding (section 6);
- the host data seam (section 7);
- what 1.x calls and how it maps onto its own types (section 8);
- how much of `@cesium/time` and `@cesium/crs` moves (section 9);
- who computes what for curvilinear nodes and deformation, and what reaches the renderer so it can tessellate warps (section 7.8).

The owner's decisions are in section 12, all six answered on 2026-12-07 and recorded as given, and the build items in section 13. **Nothing here is built.**

**Read first:** "At a glance" (section 1), the owner's direction (section 2), the data seam (section 7) and the decisions (section 12).

**What it read.** This branch at `eb9a22528a` (main, 2026-12-07) for code, items, `api/surface.txt` and design notes. CesiumJS 1.x's `origin/main` at `fb2ea23765` (this repository's remote, fetched 2026-12-07), read with `git show`; its facts cite files under **C/** (`packages/core/Source/`, 1.x's own `@cesium/core`) and **E/** (`packages/engine/Source/`). A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. "Can't tell" means nothing read says. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Decided_: the owner answered, and the item or section 2 says where.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 12.

**Words.** As AGENTS.md has them. A _reference frame_ is a coordinate system with a placement; a _tick_ is one pass of the engine loop. An _engineering reference frame_ is a dataset's design coordinates placed through a CRS (`EngineeringFrame` in code). The _binding_ is the runtime's own JavaScript and TypeScript layer over its WebAssembly module (section 2.3). A _provider_ is code behind the data seam that supplies definitions and data (section 7). _Precision_ is how finely a value is held, _accuracy_ how close it is to the truth against a stated reference, and _agreement_ whether two computations give the same bits or results within a stated bound.

**Its inputs:**

- CS-2012's done-when, with the owner's addition (the item file).
- CS-1924's answer (A): the whole reference-frame graph in the runtime, on the caller's thread, one batched query a tick (`docs/design/frames-graph-in-cesium-runtime.md`).
- CS-1821 (A: one math crate; viewers' per-call math checked against it by a vector record), CS-1822 (Karney by default, Vincenty selectable), CS-1823 (proj4rs plus closed forms in the runtime; PROJ only for EPSG lookups and grids behind CS-882's seam), CS-1824 (convert inertial positions; embed Earth orientation, leap seconds and the series), CS-1925 (B: ephemerides as a separate optional data package, known by hash, or the host's own), CS-1926 (A: built-in curvilinear kinds as CPU edges, then application functions as KHR_interactivity graphs) and CS-1792 (battle-tested crates, each reviewed; readers sandboxed). Each is _checked_ in its item's `answer`.
- CS-1457's note (`docs/design/cesium-runtime-and-cesium-native.md`, section 4.4): the runtime does no I/O.
- CS-808's `DataResourceProvider` (`packages/core/src/io/dataResources.ts`), CS-882's coordinate-operations seam (today's `CoordinateService`, `packages/frames/src/coordinates.ts`), CS-1000 (B: a separate shared package for internal utilities) and CS-1001 (planned, building it).
- The pre-release rule: cesium-runtime's API, job types, payloads and C exports change freely until the owner stabilizes a release (AGENTS.md, "Design").
- The host requirements in section 3, given in generic terms by the chief of staff on 2026-12-07.

## 1. At a glance

| Question | Answer | Status | Section |
| --- | --- | --- | --- |
| Who owns the JavaScript and TypeScript layer | The runtime repository's own binding. 2.0, 1.x and hosts call it directly; 2.0 writes no wrappers | Decided (section 2.3, 2.4) | 4 |
| What the runtime holds | The transformation math, plus small fixed tables the math can't run without (the leap-second table, the IAU 2006/2000A series): math and geodesy, time scales, Earth orientation and ephemeris evaluation, the reference-frame graph and its routing, projections, datum and grid transforms, batched transforms. It also holds the decoders of the formats it reads (12.6). No PROJ, EPSG catalog, grids, EOP table or other large data | Decided (2.1 as amended by 12.1, 2.2 as amended by 12.6); the line is this note's | 5 |
| What 2.0 keeps | Engine glue in `@cesium/core` (anchor binding, the per-tick placement, `placementOf`, `worldTransformFrame`, picks, snapping, sky inputs), taking the runtime's handles and types | Decided (2.4); the list is this note's | 5.2 |
| `@cesium/frames`, `@cesium/time`, `@cesium/crs` | Thin packages that re-export the binding, keeping CS-616's names; `@cesium/time` keeps `Clock` and the time-zone formatting | Decided (12.4 A) | 5.3 |
| Where data comes from | A data seam: the host's providers supply CRS definitions, resolved operations, grids and reference-frame data; the runtime binds bytes and refuses what it wasn't given, by name | Decided (2.2); the seam is this note's | 7 |
| PROJ | One provider behind the seam, never in the runtime's core; an optional package in the cesium-runtime repository, beside the bindings | Decided (2.2, 12.3 B) | 7.6 |
| EOP table and series | Leap seconds and the series embedded; the EOP table a release-pinned file through the seam | Decided (12.1) | 7.7 |
| Who evaluates a resolved operation | The runtime by default; a provider may evaluate one when the host opts in | Decided (12.2 B) | 7.5 |
| Warps through curvilinear nodes and deformation | The runtime answers on the CPU; the renderer draws from a form that crosses as data (a kind and its parameters, a graph, a plain grid); an operation with no GPU form is refused for warped drawing, by name, and a host that needs the warp supplies its function as an application curvilinear function | Design; Decided (12.5 A) | 7.8 |
| Who decodes grid files | The runtime, through reviewed crates under CS-1792, as a sandboxed job on bytes the host fetched; one TIFF reader with CS-1807's tiles | Decided (12.6 A) | 7.1 |
| How the bindings are built | CS-2013's; this note names what the surface needs from it | Not decided here | 6.7 |

The one-line answer: **every viewer and host calls one binding of the runtime's transformation math, synchronously once it is loaded; data comes in through one seam of providers the host chooses; and 2.0's own code over it is only engine glue.**

## 2. The owner's direction

Five directions, given on 2026-12-07 while this item was claimed, each relayed by the chief of staff. The owner's answers to decisions 12.1 to 12.3 and the point about PROJ's data (section 7.6) came the same day. They are the design's direction, not open questions. Each is quoted as given.

### 2.1 Side effects out; the runtime is math

> "and seems like we need to get those side effects out of the core library here, ideally the runtime is just math (and maybe some shared math stuff?)"

Given after reading the host requirements (section 3). What it settles:

- The non-rendering code a host uses is reachable with no side effects and no module-level state. Importing it pulls in no engine and none of core's side-effect modules. `packages/core/package.json`'s `sideEffects` lists `core/disposeShim`, `transform/irPasses`, `brep` and `scene/world/brep`, as source and as `dist` (_checked_).
- Engine-bound helpers leave the math: `FramesResolver.bindAnchor` (takes an `AnchorHandle`), `placementOf` (takes `World`, `View` and `DrawHandle`) and `worldTransformFrame` (takes a `World`) (_checked_: `packages/frames/src/resolver.ts:84`, `placementQuery.ts:107`, `local.ts:158`).
- The runtime is math. This note reads that for frames, time, CRS and core's non-rendering code: what goes into the runtime is math, and engine glue and PROJ stay outside it (section 5). It doesn't reread the runtime's other scope (styling, tiles, sources), which other decisions set.
- **Amended by decision 12.1 (2026-12-07).** The owner asked "how tiny is tiny? maybe we can amend the math only rule to super small data like this", and chose "Amend: small fixed in, EOP out (Recommended)". The rule is now: **math, plus small fixed tables the math can't run without.** The leap-second table (about 1.4 KB) and the IAU 2006/2000A series (tens of KB of fixed model coefficients) stay embedded; the EOP table (2.3 MB as text, updated weekly) goes out through the data seam (section 7.7).

### 2.2 The host supplies data; the runtime is the transformation

> "i think the host probably need to supply the PROJ data, it's too big to keep in the runtime, so we probably need some seam there to allow for PROJ, some reference frame service, etc. to provide the data. runtime is just the transformation stuff"

What it settles:

- The runtime holds the transformation math only: projections, datum and reference-frame transforms, the graph's evaluation and routing, and batched transforms. It embeds no PROJ database, EPSG catalog, grids or other large data.
- A data seam carries what the host supplies: CRS definitions and resolved operations, grids such as geoid and datum-shift grids, and reference-frame and catalog data. Behind it can sit PROJ, a reference-frame service, the host's own `CoordinateService`, or something else (section 7).
- PROJ becomes one provider, not part of the runtime. The no-MPL rule and CS-1792 then apply to the providers that ship, not to the runtime's core.
- What it left open, all since answered: whether the embedded tables stay embedded (12.1: small fixed tables in, the EOP table out), who evaluates a resolved operation (12.2: the runtime, provider opt-in) and who decodes grid files (12.6: the runtime).
- **Amended by decision 12.6 (2026-12-07).** The owner: "well, eventually the runtime is going to do tileset decoding and client-side transcoding of tiles, which will likely include things like geotiffs, so i think A, right?" The wording is now: **the runtime holds the transformation math and the decoders of the formats it reads; the host supplies the data.** The runtime still does no I/O.

### 2.3 The runtime ships its own language bindings

> "and the runtime should provide it's own language bindings so every users of it doesn't have to write their own (javascript, C/C++, rust, C#, etc.) with wasm handled appropriately throughout"

This answers CS-2012's main question: the JavaScript and TypeScript layer over frames, time and CRS is the runtime repository's own binding, not 2.0's packages with 1.x depending on them. _Decided._ Section 4 keeps the comparison as the reasoning. How the bindings are built (generators or hand-written, testing, versioning and packaging per language, and WebAssembly loading, precompiled modules, workers, bundlers, CSP, size, memory and traps) is CS-2013's ("Design: cesium-runtime ships its own language bindings (JavaScript and TypeScript over WebAssembly, C and C++, Rust, C#), so no user of it writes their own"). This note names what its surface needs from CS-2013 (section 6.7).

### 2.4 No 2.0 wrappers: a trial

The owner asked "do 2.0s thin wrappers need to exist? why not call the runtime language bindings directly?", was recommended dropping them, and answered:

> "yeah sounds good, let's try that, can always adjust as needed later"

It is a trial, open to revisiting. What it settles:

- 2.0 calls the runtime's JavaScript binding directly for frames, time and CRS math, with no wrappers of its own.
- `@cesium/core` keeps only the engine-bound pieces (anchor binding, the per-tick placement, `placementOf`, `worldTransformFrame`), and they take the runtime's handles and types directly.
- The umbrella `cesium` package re-exports the runtime's types under 2.0's names. `@cesium/frames`, `@cesium/time` and `@cesium/crs` shrink to re-exports or go away. The owner chose thin re-exports (12.4 A, section 5.3).
- The binding meets 2.0's ergonomics bar itself: 2.0's conventions, synchronous small parts before the module loads, and lazy loading for the globe-only rule. CS-2013 builds that; section 6.7 names the requirements for this surface.

### 2.5 Curvilinear nodes and deformation

> "the frame graph holding curivlinear transform nodes interacts with the defomration stuff with PROJ, right? that needs to be part of the overall design of who's computing what, since we need the renderer to be able to do tesselation on the fly for warps"

Section 7.8 answers it: for each kind of operation, who computes what on the CPU, what form crosses to the renderer, and what tessellation and selection need from it. Decision 12.5 is the condition 12.2's answer needs for warps; the owner answered A, refused by name.

## 3. The host's requirements

What a host application that embeds CesiumJS 1.x takes from 2.0 today, given in generic terms. Such a host copies parts of these packages' sources. It bundles only the names below, uses nothing from `@cesium/core/internal`, and takes `@cesium/time` only because `@cesium/frames` depends on it.

### 3.1 The names it uses, checked

Every name was checked against `api/surface.txt` and the sources on this commit. All exist where the host says. The last column says where each goes under this design.

| Entry | Name | Declared in (_checked_) | Engine-bound? | Goes to |
| --- | --- | --- | --- | --- |
| `@cesium/core` | `mat4`, `vec3` (namespaces over `Float64Array`) | `src/math/mat4.ts`, `src/math/vec3.ts` | No | The binding's math (6.2) |
| `@cesium/core` | `Ellipsoid`, `cartographic`, `fromDegrees` | `src/math/ellipsoid.ts` | No | The binding's math |
| `@cesium/core` | `eastNorthUpToFixedFrame` | `src/math/transforms.ts` | No | The binding's math |
| `@cesium/core` | types `FrameKey`, `FrameMotion`, `FrameResolver` | `src/camera/frameResolver.ts`, which imports `scene/world/types.ts` | The file is: it reaches the world's types | The binding's contracts (6.4); core's camera layer implements them |
| `@cesium/core/georeference` | `heightOffset`, `verticalExaggeration` | `src/georeference/`, which import `transform/graph.ts` and `transforms/descriptor.ts` (the IR's source text) | No, but they carry GPU inputs | CPU forms to the binding (CS-1932); GPU forms stay core's (5.1) |
| `@cesium/frames` | `createFrames`, `curvilinearFrame`, `eastNorthUpFrame`, `framePoint` | `src/frames.ts`, `curvilinearFrame.ts`, `local.ts` | No | The binding's reference frames (6.4) |
| `@cesium/frames` | `routeForward`, `routeInverse` | Re-exported from core's `camera/route.ts` through `@cesium/core/internal` | No | The binding's reference frames |
| `@cesium/frames` | `createFramesResolver` | `src/resolver.ts`; its `bindAnchor` takes an `AnchorHandle` | Yes | Core's engine glue (5.2) |
| `@cesium/frames` | type `CoordinateService` | `src/coordinates.ts` | No | The data seam's provider contract (7) |
| `@cesium/crs` | `EngineeringFrame`, `RigidPlacement`, `placeRigid` | `src/engineering/EngineeringFrame.ts`, `placement.ts`; `EngineeringFrame` names `ProjApi` and `GridSource` as types | No, but PROJ-bound | The binding's CRS (6.5), with PROJ's types replaced by the seam's |
| `@cesium/crs` | `projCoordinateService`, `loadProj` | `src/engineering/projCoordinates.ts`, `proj.ts` | No | The PROJ provider, in the cesium-runtime repository (7.6, 12.3 B) |

Nothing has moved or is missing. Two names come through another package: `routeForward` and `routeInverse` are core's, re-exported by `@cesium/frames`, and `FrameKey`, `FrameMotion` and `FrameResolver` sit in core's camera folder, whose file imports the world's types.

### 3.2 What each is for

- **Core math:** float64 placement matrices (fixed from design per dataset, fixed from site), multiply and invert, geodetic to Earth-fixed, and east-north-up at a site.
- **Georeference:** terrain height maps for vertical exaggeration and a height bias.
- **Reference frames:** one graph per scene (a site reference frame, one engineering reference frame per dataset, and east-north-up reference frames). It routes points between them (a pick into a dataset's design coordinates; measuring and snapping) and holds curvilinear terrain maps.
- **CRS:** placing a dataset that has a geographic CRS. The host loads the engineering reference frame from the CRS definition, then runs PROJ pinned to the operation the definition names, which keeps the host's existing numbers and states an accuracy. Definitions PROJ lacks fall back to the host's own `CoordinateService`. Last comes a rigid placement at an anchor (the dataset's center), giving one 4×4 matrix per dataset.

### 3.3 What it wants and lacks, and this design's answer

| The host wants | Answer | Section |
| --- | --- | --- |
| No engine types in reference frames and CRS. Every install carries `@cesium/core` today, the host's biggest cost | The binding has no engine by construction. Engine glue moves to core, and the host installs no 2.0 package for math | 5 |
| A pluggable `CoordinateService`, kept as it is, plus a PROJ mode pinned to a named operation with a stated accuracy per result | The seam keeps `CoordinateService` as a provider contract, extended with a declarative answer. Its function-valued operations stay as they are, since 12.2's answer (B) lets a provider evaluate (7.5). A pinned pipeline exists today (`ProjCoordinateRequest.pinned`, _checked_); its accuracy is the matched candidate's (`RecordedOperation.accuracy`, `matchedCandidate`, `packages/crs/src/engineering/crs.ts:117-132`). Accuracy per point comes from the graph's accuracy column | 7.1, 7.5 |
| Control over PROJ's WebAssembly: lazy or up front, a precompiled module, where grids come from (verified, offline-capable), nothing loaded before the first geographic-CRS dataset | PROJ's provider options. Today `LoadProjOptions` takes a `base` or provider, `grids` and `onProgress`, and loads on first call (_checked_: `proj.ts:78-114`); it takes no precompiled module and has no up-front mode. Both are build item 8's | 7.6 |
| Vertical datums: tidal datums and geoid sampling | Evaluated in the runtime from grids the host binds (NOAA's surfaces, geoid grids) | 7.1, 9.2 |
| Exaggeration that can be off per dataset (1.x applies it scene-wide) | In the graph, exaggeration is a curvilinear edge a dataset's reference frame passes through or not, so it is per dataset by construction. How 1.x draws an unexaggerated dataset is 1.x's rendering, out of scope | 6.4 |

### 3.4 How it calls

- **Placement:** on the main thread, about once per dataset, when it loads or moves, never per tick. Loading a geographic-CRS reference frame is async, with an `AbortSignal`; everything after is synchronous math.
- **Routing:** single points per pick or measure step, and batches of tens to hundreds of points for measure polylines and snapping. Synchronous preferred; no worker needed.
- **Data it supplies:** CRS definitions (EPSG codes or WKT, and some of its own definition objects with no EPSG code) and a fallback coordinate service. No EOP tables: it uses no time-dependent reference frames.
- **Packaging:** ESM, tree-shakeable with honest `sideEffects`, `Float64Array` throughout, and no module-level state, so a host's bundle and an engine's copy coexist. The host reports these names alone bundle to about 700 KB today, most of it reached through core (_unverified_: the host's figure; no build was run for this note).

## 4. Who owns the JavaScript layer: the comparison behind the decision

_Decided_ by the owner (section 2.3): the runtime's own binding. This is the reasoning, judged first by what the people using the API must write and watch out for.

| | A. 2.0's packages, 1.x depending on them | B. The runtime's own binding, called directly (the answer, with 2.4) | C. The runtime's binding, wrapped by 2.0's packages (2.3 before 2.4) |
| --- | --- | --- | --- |
| A host that embeds 1.x writes | Imports of 2.0's packages, which pull `@cesium/core` and its dependencies (`draco3d`, `earcut`, `ktx-parse`, `meshoptimizer`, `@cesium/runtime-wasm`, _checked_ in `packages/core/package.json`) | Imports of one binding: math, reference frames, time and CRS, no engine | As B if it calls the binding, or as A if it takes 2.0's wrappers; two APIs for one thing |
| It watches out for | 2.0's lockstep prerelease versions, and a name clash: 1.x already publishes `@cesium/core` 0.x ("Math, geometry, time, and utility primitives for CesiumJS.", 1.x's `packages/core/package.json:2-4`), and 2.0's `@cesium/core` 2.x is its engine (CS-616, CS-880) | Loading the module before the graph's first call; the binding's version | Which layer a name came from; two version trains |
| 1.x writes | Glue from `JulianDate`, `Matrix4` and `Cartographic` to 2.0's types, inside 1.x | The same glue, over the binding (section 8) | The same |
| A native host writes | Nothing from A: it calls the C interface, which A doesn't shape | The C binding, with the same functions and names as the JavaScript one (CS-2013) | The same as B |
| 2.0's own API | Unchanged | Re-exports of the binding under 2.0's names, plus engine glue in core (5.3) | Wrappers over the binding, a second surface to keep in step |

B gives every user one surface and one version to watch. A makes every other viewer depend on 2.0's engine package and its name, which already means something else to 1.x. C keeps a 2.0 layer whose only job is to rename. The owner chose B on 2026-12-07 as a trial.

## 5. Where the line falls

The rule: **math goes in the runtime; I/O, the engine, rendering and PROJ stay outside it.** Math here means pure functions of numbers and bound data: no clock, no fetch, no GPU, no engine object. Data reaches the math only through the seam (section 7).

### 5.1 Into the runtime and its binding

| From | Part | Notes |
| --- | --- | --- |
| `@cesium/core` `src/math/` (818 lines) | `vec3`, `mat4` (column-major `Float64Array`, `mat4.ts:4`), `Ellipsoid`, `Cartographic`, `cartographic`, `fromDegrees`, `eastNorthUpToFixedFrame`, `isOnPolarAxis`, `rigidMatrixError`, the constants (`C`, `GM_*`, `L_C`, `EARTH_ROTATION_RATE`) | CS-1825's math crate holds the ellipsoid and the local reference frames already. `splitDf64`, `splitVec3` and `perspectiveReverseZInfinite` are GPU math and stay core's (5.2). `horizon.ts` is culling, which goes with tile selection (CS-1649), not here |
| `@cesium/core` `scene/Body.ts` | A body's geodetic part: name, radii, rotation rate, its fixed reference frame | `Body` imports `atmosphere/model.ts` today (_checked_): the atmosphere's parameters stay core's, keyed by body |
| `@cesium/core` `src/georeference/` (3,031 lines) | The CPU forms of the built-in curvilinear kinds: geographic and geocentric, Web Mercator, transverse Mercator and UTM, Lambert conformal conic, height offset, vertical exaggeration, flattening, with their Jacobians | CS-1932 builds them as non-rigid edges (CS-1926 A). Their restricted-JavaScript source text and GPU names feed 2.0's IR and stay core's |
| `@cesium/core` `camera/route.ts`, `camera/frameResolver.ts` | `Route`, `routeForward`, `routeInverse`, `FrameKey`, `FrameMotion`, and the engine-free part of `FrameResolver` | `FrameResolver`'s contract splits (`frameResolver.ts:69-86`, _checked_). `resolve(frame, base, seconds, out)` is plain and goes to the binding. `route(…, view?: ViewId)` takes a view, and `bindAnchor` and `binding` take an `AnchorHandle`, so those go to an extension of it in core. The host names `FrameResolver`, so it gets the binding's part; a route without a view stays in the binding's part too |
| `@cesium/time` (2,439 lines) | `Instant`, `LeapSeconds`, the time scales, TDB − TT, `julianDate`, `Interval`, `IntervalSet`, Earth rotation (`icrfToFixed`, `greenwichSiderealTime`), the analytic Sun and Moon | Section 9.1 |
| `@cesium/frames` (13,176 lines) | The catalog, `Frame` and its kinds (constant, two-vector, piecewise, switch, curvilinear), trajectories (CCSDS OEM), motion, accuracy, Earth orientation, ephemerides, routes, `framePoint`, `convertPoint`, `samplePath` | CS-1924 A and CS-1929 to CS-1932 move them. OEM is text from outside, so its reader comes under CS-1792 |
| `@cesium/crs` (12,343 lines) | The engineering reference frame's evaluation (site transform, operation, geoid fallback, tidal datums), grid factors, alignments and their Fresnel integrals, design points (`designPoint`), rigid placement (`placeRigid`, `RigidPlacement`, `placeReprojected`), grid sampling | Section 9.2. Resolving a CRS definition is a provider's (7); decoding a grid file is the runtime's too, as a sandboxed job (12.6 A) |

### 5.2 Stays in 2.0's `@cesium/core` as engine glue

Taking the runtime's handles and types directly (section 2.4):

- **From `@cesium/frames`:** the resolver the camera layer uses (`createFramesResolver`, `bindAnchor`), the per-tick batched placement (CS-1924 A), `placementOf`, `worldTransformFrame`, `pickIn`, `truePick`, `createFramesPickInterpreter`, `attachSky` and `skyState`, `rigPreset`, `drawnThrough`.
- **From `@cesium/crs`:** snapping (`ClientSnapService`, `refiningSnap`, the snap results), design picks (`pickDesign`), `georeferenceTileset` and `tilesetGeoreference` (they take a `Tileset3D`), and `engineeringPlacement` and `placeHosted`, which take or return core's `Georeference` (`placement.ts:38`, `:116`, _checked_). If `Georeference`'s placement modes turn out to be plain data, those two move to the binding instead (_unverified_).
- **`FrameResolver`'s engine part:** `route` with a view, `bindAnchor` and `binding`, as an extension of the binding's `FrameResolver` (5.1).
- **Core's own:** GPU math (`splitDf64`, `splitVec3`), the transform graph's IR, autodiff and WGSL emission, the df64 center pass, the curvilinear GPU forms, and the atmosphere's per-body parameters.

Which of the crs and frames names above are engine-bound was read from their signatures and imports on this commit (_checked_ for `placementOf`, `worldTransformFrame`, `bindAnchor`, `georeferenceTileset`, `snap.ts`'s import of `meshGeometry`; the rest _unverified_ beyond their names). Build items 5 and 6 confirm each.

### 5.3 What becomes of `@cesium/frames`, `@cesium/time` and `@cesium/crs`

Decided by 12.4 (the owner, 2026-12-07: "A: thin re-exports (Recommended)"): they stay as thin packages that re-export the binding, keeping CS-616's names.

- **Each package** re-exports its part of the binding under 2.0's names. `@cesium/time` keeps its own `Clock` (it implements core's `SceneClock` with core's `Emitter`, _checked_ `packages/time/src/Clock.ts`) and the time-zone formatting (`timeParts`, `placeZone`, `ianaOffsetMinutes`, `ianaAbbreviation`, `ZoneLookup`; it rests on the platform's `Intl`). Re-exports keep identity, so a value imported through `@cesium/frames` is the binding's own object, and a program that imports both sees one class.
- **The umbrella's** `cesium/time`, `cesium/frames` and `cesium/crs` entries (`packages/cesium/package.json`, _checked_) keep re-exporting the three packages, as today.
- **The engine glue** of section 5.2 goes to core, and the PROJ provider goes to the cesium-runtime repository (12.3 B).
- **The binding takes 2.0's conventions and names** in the first place (section 6.1), so renames in re-exports should be rare; each one is a named exception in the import-boundary test.
- **`@cesium/measure` and `@cesium/ui`** keep importing the three packages. What else `@cesium/measure` becomes is not decided here.
- **`test/importBoundary.test.ts`:** its six capability packages stay six. Each of the three now depends on the binding, and its `REEXPORTS` list names their re-exports of it.
- **`api/surface.txt`:** the three packages' rows and the umbrella's now name the binding's exports at the pinned release, so a runtime release that changes them shows as a diff here, as a 2.0 change does today. The binding's names become part of 2.0's public API, so CS-102's review covers them.
- **CS-1001's internal shared package** shrinks: most of what siblings take from `@cesium/core/internal` today is math (`C`, the `GM_*` constants, `mat4`, `vec3`, `multiply`, `invertAffine`, `routeForward`, the curvilinear helpers; _checked_ in `api/surface.txt`), which moves to the binding. What remains (`Emitter`, bulk work, the data-resource helpers, the lens functions) serves the packages that still need it.
- **Undoing it,** if the trial (2.4) holds and the packages later go: delete the three, move `Clock` to core and the formatting to `@cesium/ui`, and change the boundary test, `docs/design/package-map.md` and the surface (12.4's option B).

### 5.4 Module-level state

The binding has none that a second copy could disagree with. Today's TypeScript has three kinds (_checked_ by a search for module-scope `let`, `Map`, `Set` and `WeakMap`):

- **Scratch buffers and recursion guards** (`mat4.ts`'s `scratch`, `chebyshev.ts`'s `T`, `Frame.ts`'s `level`, `motion.ts`'s `depth`, `earthOrientation.ts`'s `below` and `above`): harmless to a second copy, but they assume one thread. They go with the port.
- **Constant tables** (`crs`'s key sets, `spk.ts`'s `STATE_TYPES`): harmless.
- **Shared registries and caches keyed across callers:** `frames`' `sharedLoads.ts` (`loads`, `manifests`), `presets.ts`'s `memo`, `Trajectory.ts`'s `byFrame`; `crs`' `proj.ts` (`loaded`, `sources`, `gridStates`), `projNode.ts` (`swept`, `claimed`), `snap.ts` (`outOfSightRuns`, `DRAWN`), `georeferenceTileset.ts`'s `declarations`; `time`'s `format.ts` formatter caches. Under this design they become state of an object the caller holds (a graph, a provider), or stay with engine glue in core. The binding keeps none at module scope.

## 6. The surface

### 6.1 Rules for every binding

Binding-neutral, with the JavaScript shape as the first binding. Each is a _design_ call (section 11).

- **2.0's conventions and names:** `Float64Array` vectors and column-major matrices, `out` parameters that are returned, radians and meters in `Cartographic`, `Instant` for time. Other bindings map them to their language's types (CS-2013).
- **Handles, not copies:** a graph, a reference frame, a bound operation or a bound grid is a handle into the module's memory, which the JavaScript binding shows as an object with methods. How a handle is laid out and checked is CS-2013's (R9).
- **Batches are columns:** N points in, N points out, with a status column and, where asked, an accuracy column (1σ, meters).
- **Errors:** a batch answers a status and a reason per row, never a throw. A synchronous call that answers one value throws a domain error: today's `FrameUnavailableError` (a reference frame, or the data it needs, isn't available: an unbound EOP table, an instant past the data), `TwoVectorDegenerateError`, `PiecewiseJumpError` and `GeoreferenceError` (a CRS or an operation the seam didn't resolve or bind). Job-shaped calls use the refusal and trap types CS-2013 picks. The class names are CS-102's API review's to settle, and how the binding raises them is CS-2013's (R10). No panic crosses (CS-1781).
- **Sync after one async step:** loading the module, and resolving and fetching data through providers, are the only async steps, each with an `AbortSignal`. Binding fetched data and every call after it are synchronous, on the caller's thread (7.2).
- **Time crosses as one float64:** TT seconds past J2000, as `Instant` holds it (`packages/time/src/Instant.ts`, _checked_; the frames note's section 10). Section 8.2 says what that costs 1.x.

### 6.2 Math and geodesy

From core today, with CS-1825's crate under it:

- `vec3`, `mat4` and their functions; `Ellipsoid` (`WGS84`, `MOON`, any radii; geodetic and Earth-fixed conversions with 2.0's height correction, surface normals, the foot of a point, ray intersection); `Cartographic`, `cartographic`, `fromDegrees`; `eastNorthUpToFixedFrame` and the other local reference frames (north-east-down, heading-pitch-roll); the physical constants; `Body`'s geodetic part (`EARTH`, `MOON`, `MARS`).
- Geodesics and rhumb lines (CS-1826: Karney by default, Vincenty selectable for 1.x).
- The built-in curvilinear kinds' CPU forms, forward, inverse and Jacobian (CS-1932): what `heightOffset` and `verticalExaggeration` describe for the host.

These are per-call math (CS-1821): single points, called many times a tick. They must answer synchronously before the module loads, from the binding's own code checked against the crate's vector records (CS-1821 A's pattern; requirement R2 in section 6.7).

### 6.3 Time

- `Instant` (from UTC, TAI, TT, TDB, ISO text and Julian dates), `LeapSeconds` (the built-in table, its expiry, and a newer table bound through the seam), TDB − TT, UT1 − UTC once an EOP table is bound, `julianDate`, `Interval`, `IntervalSet`.
- Earth rotation and orientation: `icrfToFixed` (today the analytic Earth rotation), and the precise ICRF to ITRF matrix by IAU 2006/2000A once Earth orientation data is bound (CS-1828).
- The analytic Sun and Moon (`sunPosition`, `sunDirection`, `sunElevation`, `sunTimes`, `moonPosition`, `moonAxes`).
- `Instant`'s conversions stay synchronous before the module loads (CS-1924's answer: they stay in TypeScript, checked against CS-1927's record, until the module is loaded). After it loads, a newer leap-second table bound through the seam reaches them too, so a host never sees two tables.

### 6.4 Reference frames

- **The graph:** one per scene, an object the caller holds (no module-level catalog). `createFrames` builds the catalog's reference frames over it; `eastNorthUpFrame`, `curvilinearFrame`, `twoVectorFrame`, `piecewiseFrame`, `switchFrame` and trajectories add the host's. Constant reference frames need no data; time-dependent ones need bound data and say which they lack (7.4).
- **Points:** `framePoint`, `convertPoint`, `routeForward` and `routeInverse`, one point or a batch, at one time or N times, with motion and accuracy on request.
- **The tick query** (CS-1924 A): place a list of reference frames in a root at a time, one batch a tick. 2.0's camera layer calls it from core (5.2). A host that places datasets once per load never needs it.
- **Exaggeration per dataset:** a dataset bound under a curvilinear reference frame with `verticalExaggeration` is exaggerated; one bound beside it isn't. That is the graph's answer to the host's ask (3.3).
- **The resolver's contracts** (`FrameKey`, `FrameMotion`, `FrameResolver`, `Route`) are the binding's types, which core's camera layer implements.

### 6.5 CRS

- **`EngineeringFrame`:** created from a definition (`EngineeringFrameDefinition`: name, body, CRS reference, site transform, alignments, pinned pipeline, area of interest, geoid fallback, fallback sigma, tidal surfaces) and a provider chain (section 7.3), async with an `AbortSignal`. Today the definition also takes `proj` and `grids` (_checked_: `EngineeringFrame.ts:173-185`); those become the provider's. After creation, forward, inverse, grid factors and accuracy are synchronous.
- **Placement:** `placeRigid` (one 4×4 at an anchor), `RigidPlacement`, `placeReprojected`. (`engineeringPlacement` and `placeHosted` take core's `Georeference`, so they are glue, 5.2.)
- **Alignments and tidal datums:** `Alignment`, `designPoint`, `tidalSurfaces`, evaluated in the runtime from what the host binds.
- **Grids:** `gridFactors`; geoid and datum-shift grids arrive through the seam as file bytes, are decoded by the runtime and sampled there (7.1, 12.6 A).
- **Types the seam defines:** `CrsRef`, `CrsUnits`, `AreaOfInterest`, `GridFactors`, `CoordinateOperation`, `CoordinateRequest`, `ResolvedCoordinates`, `CoordinateService` (section 7).

### 6.6 What a host writes

A sketch, to fix ideas, of the host's placement path (section 3.4) under this design:

```ts
// Sketch, not an API. `runtime` is the binding's module, loaded once (CS-2013 says how).
const frames = runtime.createFrames(); // a graph the host holds
const site = frames.eastNorthUpFrame("site", frames.ITRF, WGS84, siteEcef);
const design = await runtime.EngineeringFrame.create(definition, {
  providers: [projProvider, hostCoordinateService], // tried in order (7.3)
  signal,
}); // async: resolve, fetch and bind
const placement = runtime.placeRigid(design, anchor); // synchronous from here on
const out = runtime.routeForward(route, points, outColumn); // a pick or a batch
```

### 6.7 What this surface needs from CS-2013

Inputs to CS-2013, not designed here:

- **R1. Synchronous calls on the caller's thread** once loaded, in place, with no worker (the host's routing, 2.0's tick query). On the page's main thread that means WebAssembly on the page. 2.0's page bundle has none today: it runs all WebAssembly in its workers, and its CSP guide gives the page no `'wasm-unsafe-eval'` (`docs/design/examples-and-the-gallery.md`, "Content Security Policy", _checked_). CS-2013 brings per-tick calls on the page and `'wasm-unsafe-eval'` to the owner as a decision; this requirement depends on that answer and presumes neither way. R2's synchronous parts, in plain JavaScript, need no WebAssembly on the page under either answer.
- **R2. Synchronous small parts before the module loads:** the per-call math (6.2) and `Instant`'s conversions (6.3) answer with no module, checked against the crate's records.
- **R3. A precompiled module** handed in, as `DecoderContext.wasmModule` takes one for decoders today (`packages/core/src/source/types.ts:361`, _checked_), and an async load with an `AbortSignal`.
- **R4. The globe-only rule:** a globe-only 2.0 Viewer loads none of the series, the EOP parser, the DAF reader or the ephemeris (`test/importBoundary.test.ts:1395`, plan 5a's call 32). Today `scripts/checkBundle.mjs` searches only the JavaScript chunks for the series and the DAF reader (its `SERIES` and `DAF_ID`, lines 172-178, and the search at line 574, _checked_); of the runtime's module it checks only that the emitted file equals the pinned package's. The module already links `cesium-time-channel` (`cesium-runtime/crates/wasm/Cargo.toml`, _checked_), and CS-1828 builds IAU 2006/2000A and the EOP for the time side channel, so the series reach `cesium_runtime.wasm` with CS-1828, before CS-1930 adds the graph's exports. The check has to read the module by then (build item 11, which CS-1828 and CS-1930 need). Under 12.1's answer the series stay embedded and the EOP table comes through the seam, so the series need a part of the module a globe-only Viewer doesn't load; how is CS-2013's. **Amended (the owner, 2026-12-07, on CS-2013's question):** "(a) Allow small tables (Recommended)": small fixed tables such as the series may sit inside the runtime's one module, which a globe-only Viewer loads; the rule stays strict for the JavaScript bundle, the EOP parser, the DAF reader and the ephemerides (`docs/design/cesium-runtime-language-bindings.md`, section 13, R4).
- **R5. A math-only host pays for math only.** The runtime's module is 1,286,639 bytes (374,476 brotli: `cesium-runtime/wasm/cesium_runtime.size.json` on main at `9df7098e37`, after CS-1957's rebuild; CS-2004 measured it) and holds styling, tiles, sources and text. A host that places datasets shouldn't load those. The owner said of the text jobs, on CS-2004, "would love for there not to be a second module" (_checked_ in its item). Whether a math-only build, a feature split or one module meets both is CS-2013's to bring to the owner.
- **R6. ESM, tree-shakeable, honest `sideEffects`, no module-level state,** and two copies (a host's and an engine's) working side by side. A handle made by one module instance is refused by another, by name, never read as one of its own.
- **R7. 2.0's conventions** (6.1), and the same functions and names in every binding.
- **R8. The data seam's provider contract in each binding** (section 7), including a JavaScript provider written by a host, and the async resolve-and-fetch helper over providers (7.2) in each language's own terms.
- **R9. Handles:** their layout (an index and a generation, as the frames note's section 10 proposes, or another) and how a stale or foreign one is refused.
- **R10. Errors:** how a status row becomes a language's error. For this surface's synchronous math, domain errors (6.1); for jobs, CS-2013's refusal and trap types. CS-2013 reconciles the two in its own note, and CS-102 reviews the final class names.
- **R11. Binding large data off the tick:** binding copies and checks its bytes, so its time grows with their size (a grid, an ephemeris). The host binds at load, not per tick; a binding that can bind in a worker and hand the handle over would keep a large grid off the main thread. Whether that is possible, and its cost, is CS-2013's; this note can't tell the time a bind takes until one is measured.

## 7. The host data seam

### 7.1 What crosses

Two layers, kept apart:

- **Bytes:** CS-808's `DataResourceProvider` (`read(name, { signal, onProgress, maxBytes })`) finds bytes by name and never vouches for them (`dataResources.ts`, its header, _checked_). It stays as it is, below the providers, in host code. The runtime never calls it: it does no I/O (CS-1457).
- **Meaning:** a provider answers a request with data the runtime binds. What crosses, all plain data:
  - **A resolved definition:** the CRS's units, axes and body (`CrsUnits`), and its area of use.
  - **A resolved operation, as data:** a pipeline of steps the runtime evaluates: axis order and unit changes, projections with their parameters, Helmert transforms (with rates and epoch), grid shifts and geoid steps naming their grids by content hash. 2.0 already has this shape: `parsePipeline`, `formatPipeline`, `Pipeline`, `PipelineStep` and `PipelineGrid` in `@cesium/crs` (_checked_ in `api/surface.txt`). Each operation carries its stated accuracy (1σ meters, or none with a reason, as `CoordinateOperation.accuracy` and `accuracyNote` do today), a description, and credits.
  - **Grids:** the file's bytes as the host fetched them (GTX, the GeoTIFF form PROJ-data uses, NOAA's tidal surfaces), with the file's hash, its credit and license line from the source's catalog, and the name an operation refers to. The runtime decodes them (12.6 A) into a plain grid (extent, spacing, axis order, units, the no-data value and the samples), the buffer both the CPU and the GPU sample (7.8).
  - **Reference-frame data:** the EOP table (12.1), newer leap-second tables, ephemeris kernels (CS-1925 B).
- **Never:** code. A provider's operation crosses as data; a provider evaluates one itself only when the host opts in (12.2 B, 7.5).

### 7.2 Sync or async

Matching the host's path (async only at load, then synchronous):

1. **Resolve** (async, with an `AbortSignal`): the provider chain answers with a definition or an operation. A provider may fetch, through its own `DataResourceProvider`.
2. **Bind** (synchronous, once the data is in hand): the runtime checks what it was given under CS-1792's limits, checks each hash, and returns a handle or a refusal. Its cost grows with the data's size (R11).
3. **Evaluate** (synchronous): single points or batches, as often as the caller likes.

**Where step 1 runs.** Two shapes were weighed:

- **The binding runs the chain:** `EngineeringFrame.create(definition, { providers, signal })` resolves, fetches and binds. One call for the host. But the binding then holds async code and calls back into host code, which in C means callbacks across the boundary.
- **A sync-only interface, with the chain outside it:** the module's interface is bind and evaluate only, all synchronous. Resolving and fetching is a helper layer over providers in each language's binding package, outside the module, and a host may run the chain itself and hand the resolved data to bind.

_Design_ (section 11): the second. Every binding's core stays synchronous and the same across languages; the helper gives a JavaScript host the one-call shape of the first; and a host that already resolves its own definitions skips the helper. How each binding ships the helper is CS-2013's (R8).

### 7.3 Swapping providers

- A provider is a value the caller passes, never a registry: `EngineeringFrame.create(definition, { providers })`, `frames.bind(data)`. No module-level default.
- **A chain:** providers are tried in order, and each answer names its provider. A provider answers in one of three ways, kept apart: an answer; "not mine" (it doesn't know this definition), which passes the request to the next provider; or a failure (a fetch failed, a pin didn't match, an abort), which stops the chain and is reported with its reason, so a passing fault never sends a definition to a different provider with different numbers. The host's order is PROJ pinned to a named operation, then its own `CoordinateService`.
- **Swapping** is a new resolve and bind. The handles it replaces stay valid until released, and the graph's revisions go up only for the reference frames that changed, so a viewer redraws only those.
- **Versions:** the seam's contract carries its own version, under CS-1779's rules (an additive minor version, refusal by name on a major mismatch). A provider declares the version it speaks.

### 7.4 Refusing by name

The runtime answers only what it was given. Each refusal is a status row naming what is missing and who supplies it, for example:

- "no operation bound for EPSG:2263 to EPSG:4979: no provider answered";
- "grid us_noaa_g2018u0.tif (sha256 fa9a40…) not bound: the operation's geoid step needs it";
- "Earth orientation not bound: ICRF to ITRF at 2026-12-07 needs an EOP table";
- "step +proj=deformation is not one the runtime evaluates: its provider must evaluate it" (7.5).

As today, nothing extrapolates past bound data: an instant past an EOP table's predictions or outside an ephemeris's span is refused (CS-1824, the frames note's section 4.1).

### 7.5 How it fits the seams that exist

- **CS-808 (`DataResourceProvider`):** kept, unchanged, beneath the providers. Not extended: it stays bytes by name.
- **CS-882 (the coordinate-operations seam, today's `CoordinateService`):** extended. `resolve(request, { signal })` stays. The answer gains a declarative form, the operation as data of 7.1, which the runtime evaluates. Today's function-valued `CoordinateOperation` runs its `forward` and `inverse` in the provider (`packages/frames/src/coordinates.ts:102-104`, _checked_), which is a provider evaluating. 12.2's answer (B, provider opt-in) keeps it as it is, as the host wants. CS-882's split of PROJ from `@cesium/crs` becomes the PROJ provider (7.6).
- **The frames note's graph edits** ("bind data (a newer EOP table, ephemeris packs)", its section 5.1, and section 5.3): they become the seam's reference-frame half. Nothing else changes.
- **What it replaces:** `EngineeringFrameDefinition.proj` and `.grids`, and `EngineeringFrame`'s type-level tie to `ProjApi` and `GridSource`. PROJ stops being where the engine's operations run for every step the runtime evaluates, unless the host opts in (12.2 B).
- **A provider-evaluated operation** (12.2 B, the host's opt-in) is a viewer's edge in the graph, as the frames note's section 4.5 has for application functions: the route returns it as a step, and the binding calls its provider. It is slower (a call out per batch) and is what keeps a host's own numbers when it needs PROJ's exactly. It has no form the GPU can evaluate, so it is refused for warped drawing (12.5 A, 7.8).

### 7.6 PROJ as a provider

- **What it does:** resolves EPSG codes, WKT and pinned pipelines (`resolveOperation`, `listOperations`, the pinned `pipeline`, _checked_), lists the grids an operation needs, checks each against the PROJ-data catalog's pins (`projPins.ts`, _checked_), and hands the seam the operation as data and the grid files' bytes, which the runtime decodes (12.6 A). It loads PROJ's WebAssembly lazily by default, up front on request, or from a precompiled module (build item 8), and works offline from bytes the host serves.
- **Licenses,** as the code records them (`proj.ts`'s header, _checked_): PROJ and proj.js are MIT; `proj.db` carries the EPSG Dataset under IOGP's terms of use; each grid carries its own license, from PROJ-data's `copyright_and_licenses.csv` (`GridCatalog.credit`). Which libraries proj.js's build links (SQLite, libtiff and others) and their licenses weren't read for this note (_unverified_); build item 8 checks each against the no-MPL rule before the provider ships. Grids and `proj.db` are data, not code; their terms travel with the provider, not the runtime.
- **Where it ships:** the cesium-runtime repository, as an optional package beside the bindings and versioned with them (12.3 B). The core runtime embeds no PROJ, and none of the provider links into the runtime's module. CS-1792's review and the no-MPL rule apply to its dependencies. The runtime repository takes on proj.js, PROJ's pins, the grid catalog's trust chain and a JavaScript test runner for it (`docs/orchestration/cesium-runtime-move.md`).
- **Where PROJ's data comes from.** The owner, 2026-12-07, asked "we have [the fork's repository], to lean on here already, too, would that work instead of embedding in the runtime repo?", then said "yeah, it's a fork of osgeo's proj-data with a few additions to it, otherwise it's the same". (The bracket stands for the repository's name, kept out until it is confirmed public.) So:
  - **Code and data are apart.** The provider's code (loader, operation pins, the catalog's trust check) is the optional package of 12.3 B. Grids are never in the runtime repository: they always come through the data seam. So do PROJ's WebAssembly and `proj.db`, read by name and checked against their pins, as `proj.ts` does today.
  - **The default grid source** is Cesium's fork of OSGeo's PROJ-data (with a few additions). It is pinned the way 2.0 pins PROJ-data 1.25.0 today (`PROJ_DATA_CATALOG` in `packages/crs/src/engineering/projPins.ts`, _checked_): the catalog and the license list known by SHA-256 as the trust root, each grid checked against its catalog entry, and each grid's license and version named. A host may point the provider at another source, such as an offline mirror or OSGeo's own distribution, with that source's catalog pinned the same way.
  - **The fork's additions** enter the pinned catalog as entries like the upstream ones (name, size, SHA-256, agency and license), so one trust root covers them. Each addition's license is read and recorded with its date, as `docs/design/reference-data.md` requires for every grid ("have legal confirm before shipping"; attribution where a license asks for it, as for CC-BY-4.0 grids), before the pinned catalog takes it.
  - **To confirm on the other machine** (the fork can't be read from this one, so none of this is guessed here): whether the fork is public, and if so its name; its catalog and license file names (upstream's are `files.geojson` and `copyright_and_licenses.csv`); its release tags, and which one to pin; where its additions sit, and whether its catalog lists them in upstream's form.

### 7.7 Earth orientation, leap seconds and ephemerides

Decided by 12.1 (the owner, 2026-12-07: "Amend: small fixed in, EOP out (Recommended)"):

- **The leap-second table:** about 1.4 KB, needed by every time conversion. It stays embedded (`cesium-runtime/crates/frames/src/leap_seconds.rs`, `BUILT_IN`), and a newer table can still be bound through the seam (the crate already reads IERS's `Leap_Second.dat`).
- **The IAU 2006/2000A series:** tens of KB of fixed model coefficients that never change. They stay embedded. The globe-only rule still keeps them out of a globe-only Viewer's load (CS-1924's answer: loaded on first precise or inertial use; R4). **Amended (the owner, 2026-12-07, on CS-2013's question):** "(a) Allow small tables (Recommended)": small fixed tables such as the series may sit inside the runtime's one module, which a globe-only Viewer loads; the rule stays strict for the JavaScript bundle, the EOP parser, the DAF reader and the ephemerides (`docs/design/cesium-runtime-language-bindings.md`, section 13, R4).
- **The EOP table:** 2.3 MB as text or a few hundred KB packed, updated weekly. It becomes a release-pinned file served through the data seam, known by hash and refused by name when missing, as CS-1925 B does for ephemerides. A host may bind a newer table.
- **Ephemerides:** already behind the seam (CS-1925 B: a separate optional data package known by hash, or the host's own kernels; CS-1940 A: SPK and PCK excerpts). No change.

The sizes are as the chief of staff gave them to the owner; this note didn't measure them.

### 7.8 Curvilinear nodes and deformation: who computes what

The owner's point of 2026-12-07 (section 2.5): the graph's curvilinear nodes and PROJ's deformation meet, and the renderer must tessellate warps on the fly. The split, for every kind:

- **The runtime computes every CPU answer** in binary64: placement, picks, measurements, accuracy and point batches through any route (CS-1924 A, CS-1932, CS-1975).
- **The renderer draws a warp per vertex** from a form it can evaluate on the GPU, and tessellates and selects from that form's derivatives or bounds. In 2.0 the route compiler writes one fused WGSL function per route shape (`transform-graph.md`; `application-curvilinear-functions.md`, section 10.1).
- **What crosses to the renderer is data:** a kind and its parameters, a graph, a plain grid, or a fitted lattice. Never shader code (CS-1778).
- **A rigid placement needs no GPU form at all.** One 4×4 at an anchor (the host's path, section 3.2) is computed on the CPU and drawn as any affine placement.

| Kind | CPU (who computes) | What crosses to the renderer | GPU form | What tessellation and selection need |
| --- | --- | --- | --- | --- |
| Built-in curvilinear kinds: geographic and geocentric, Web Mercator, transverse Mercator and UTM, Lambert conformal conic, height offset, vertical exaggeration, flattening | The runtime's graph, with closed-form Jacobians (CS-1932, the frames note's section 4.5) | The kind and its parameters, as a route's step (the frames note's section 5.4, step 4) | 2.0's route compiler emits WGSL from each kind's IR form, the restricted-JavaScript text its descriptor carries (`packages/core/src/transforms/descriptor.ts`, _checked_); parameters are uniforms, and a parameter that enters linearly needs no per-tick work (`transform-graph.md`, "Parameterized functions") | The Jacobian, closed form. Tessellation's curvature M₂ is read from the Jacobian by central differences, since the IR's Hessian at Earth scale is rounding noise (`packages/core/src/transform/curvature.ts`, its header, _checked_). Selection's drawn bounds come from sampling (`curvilinearBounds.ts`); Taylor bounds swell for geodetic maps (`transform-graph.md`, "Bounds") |
| Application functions (KHR_interactivity graphs) | The runtime's style tree, with forward-mode autodiff (CS-1974, CS-1975) | The graph and its parameters, as data | 2.0's reader into its IR, then the route compiler's WGSL (`application-curvilinear-functions.md`, sections 8.1 and 10.1). Which sources may supply a graph is that note's decision 13.5 | J and H from the IR's autodiff, interval and Taylor bounds (`ir/ad.ts`, `ir/interval.ts`, `ir/taylor.ts`), and M₂ by differences as above |
| PROJ-resolved projections and datum transforms | The runtime evaluates the operation as data (12.2 B) | Each step that is a built-in kind or affine, as the rows above: axis and unit changes and a Helmert transform at one epoch are affine; a Helmert with rates is affine at each tick's time | As the built-in kinds, and affine runs collapsed into matrices | As the built-in kinds. A step the runtime evaluates only through proj4rs, or one a provider evaluates when the host opts in, has no GPU form, so it is refused for warped drawing (12.5 A, below) |
| Grid shifts and geoid heights | The runtime decodes the grid file (12.6 A) and samples the decoded grid in binary64, bilinearly | The decoded grid and its place in the route, so the CPU and the GPU read the same samples | The renderer uploads the grid and samples it in the vertex stage, interpolating by hand from loaded samples rather than by the hardware's filter, whose weights are of limited precision on some devices (_unverified_ here). Today's WGSL emitter binds no table as storage or a texture and refuses a program that reads one (`packages/core/src/ir/wgsl.ts:98-102`, _checked_): this is new IR work | A bilinear grid is continuous, but its slope jumps at cell edges, so its chord error there is set by the jump, not by M₂, and the subdivision has to see cell edges. Bounds are exact and cheap: bilinear interpolation never leaves the range of the samples it reads, so a tile's bound is the range of the samples under it |
| Time-dependent deformation (a velocity grid with a reference epoch; `transform-graph.md`'s gallery case 8, subsidence) | The runtime: the grid's displacement times the time since the epoch | The plain grid and the epoch; the time is a parameter | As a grid shift. Time enters linearly, so it is a uniform with no per-tick work. A model whose time enters otherwise needs the df64 center pass each tick, whose error on the Apple M2 is float32 or worse, so the CPU writes the records there (`transform-graph.md`, "The df64 center pass") | As a grid shift; the bound over a time range is the samples' range times the time span |

**Grids are decoded once, by the runtime (12.6 A).** The runtime decodes the file as a sandboxed job on bytes the host fetched, and the decoded grid is the buffer both the CPU samples and the renderer uploads. 12.6's answer came after the GPU need was weighed; it doesn't change what crosses to the renderer, only who decodes.

**A viewer with no route compiler** (1.x, a native host) gets the CPU answers either way. Warped geometry for it is CS-1793's renderer-agnostic output, not this note's.

**12.2's answer meets warps here (12.5 A).** An operation a provider evaluates on the CPU is a black box to the GPU, and so is a step only proj4rs evaluates. Such a true black box is refused for warped drawing, by name. The refusal names both routes: "operation X has no GPU form: supply its function as an application curvilinear function (a KHR_interactivity graph), or place the content rigidly". Why: a host that needs the warp supplies its function as an application curvilinear function (`docs/design/application-curvilinear-functions.md`, CS-1973 to CS-1975). The runtime holds it, and 2.0's IR emits it as WGSL with its derivatives, so it tessellates on the fly like any other curvilinear node (the second row above). Rigid placement, picks, measurements and point batches still work through a black box on the CPU.

## 8. What 1.x calls, and how it maps

1.x calls the binding directly, as 2.0 and a host do. How 1.x adopts it in its own repository is CS-1439's and the 1.x team's; this section says what the binding offers for each of 1.x's calls.

### 8.1 Reference frames

| 1.x today | The binding |
| --- | --- |
| Placing a list of reference frames each tick: 1.x composes each primitive's and entity's `modelMatrix` itself (_unverified_ beyond `Transforms`), from `Transforms`, which spreads `FixedFrameTransforms` and `CelestialFrameTransforms` (E/`Core/Transforms.js`, _checked_) | The tick query (6.4): one batch a tick, 16 float64 per row, read into 1.x's `Matrix4` (column-major too: "indexable as a column-major order array", C/`Matrix4.js:35`) |
| Batched transforms of points: `computeIcrfToFixedMatrix(date, result)` (E/`Core/CelestialFrameTransforms.js:245`), then one multiply per point | `routeForward` over a column of points, in one call |
| `eastNorthUpToFixedFrame`, `northEastDownToFixedFrame`, `headingPitchRollToFixedFrame` (C/`FixedFrameTransforms.js`) | The local reference frames of 6.2; 2.0's `eastNorthUpToFixedFrame` already matches 1.x's, pole and center cases included (`packages/core/src/math/transforms.ts:14-21`) |
| `computeIcrfToMoonFixedMatrix`, `computeMoonFixedToIcrfMatrix` | The catalog's `MOON_ME` and `MOON_PA`, with the default ephemeris package bound (CS-1925 B) |

### 8.2 Time

| 1.x today | The binding |
| --- | --- |
| `JulianDate`: `dayNumber` and `secondsOfDay` on TAI internally (C/`JulianDate.js:197-230`) | `Instant`: tt = (dayNumber − 2451545) × 86400 + secondsOfDay + 32.184 s |
| `TimeStandard.UTC`, `TimeStandard.TAI` | `Instant.fromUtc`, and TAI, TT, TDB and UT1 |
| `JulianDate.leapSeconds`: a mutable module-level array, 28 entries, the last for 2017 at 37 s (C/`JulianDate.js:1201-1229`) | The built-in table with its expiry, or a newer one bound through the seam; 1.x can fill its array from it |
| `EarthOrientationParameters` and `Iau2006XysData`, fetched into module-level `CelestialFrameTransforms.earthOrientationParameters` and `iau2006XysData` (E/`Core/CelestialFrameTransforms.js:167, 180`); `preloadIcrfFixed(interval)` loads them; `computeIcrfToFixedMatrix` answers `undefined` until they load | IAU 2006/2000A with the EOP table bound through the seam; until it is, a refusal naming it (7.4). `preloadIcrfFixed` becomes "bind the EOP data", async, and the calls after it synchronous |
| `computeTemeToPseudoFixedMatrix`, with UTC "as an approximation of UT1" (E/`Core/CelestialFrameTransforms.js:100`, per `cesium-runtime-shared-math.md` section 6.2) | Nothing silent: without EOP the precise matrix is refused by name, and the analytic Earth rotation (`icrfToFixed`) states its accuracy. Whether 1.x keeps its fallback is the 1.x team's |

**Precision.** `Instant` holds TT seconds past J2000 in one float64. Near 2026, |tt| is about 8.5 × 10⁸ s, so its step is 2⁻²³ s, about 1.2 × 10⁻⁷ s. 1.x's `secondsOfDay` is under 86,400, so its step is about 1.5 × 10⁻¹¹ s. Converting a `JulianDate` to an `Instant` rounds it to that step of about 0.12 µs, so the rounding error is at most half of it, about 0.06 µs. At the equator the Earth's surface moves about 465 m/s, so that is at most about 0.03 mm of rotation; a satellite at 7.8 km/s moves at most about 0.5 mm in it. Both are upper bounds. That is precision lost at the crossing, not accuracy: the models' own accuracy (EOP predictions, the ephemeris) is far coarser. If 1.x needs its finer step, a two-part time is an additive change to the exports (CS-1930's).

### 8.3 CRS

| 1.x today | The binding |
| --- | --- |
| `Ellipsoid` (C/`Ellipsoid.js`): `cartographicToCartesian`, `cartesianToCartographic`, `scaleToGeodeticSurface`, `geodeticSurfaceNormal` | `Ellipsoid` (6.2). The same Newton iteration, with 2.0's height correction: heights differ from 1.x's by up to a few micrometers, by design (`cesium-runtime-shared-math.md`, section 4.1) |
| `Cartographic`: longitude and latitude in radians, height in meters | The same fields and units (`packages/core/src/math/ellipsoid.ts:8-12`, _checked_) |
| `MapProjection`: `GeographicProjection`, `WebMercatorProjection` (spherical equations, C/`WebMercatorProjection.js`) | The closed forms (CS-1823, CS-1932). 2.0's Web Mercator is the spherical EPSG:3857 on the semi-major axis (`packages/core/src/georeference/webMercator.ts:1-5`, _checked_), so the two describe the same map |
| No reprojection, datums or geoid outside I3S (`cesium-runtime-shared-math.md`, sections 7.1 and 9.4) | Reprojection through the seam's operations, datum shifts and geoid heights from bound grids, tidal datums from bound surfaces |
| `EllipsoidGeodesic` (Vincenty), `EllipsoidRhumbLine` | Geodesics with Vincenty selectable for parity (CS-1822) |

## 9. How much of `@cesium/time` and `@cesium/crs` moves

Each part is weighed against the no-MPL rule, CS-1792's crate reviews and the globe-only rule.

### 9.1 `@cesium/time`

| Part | Moves? | No-MPL | CS-1792 | Globe-only |
| --- | --- | --- | --- | --- |
| `Instant`, scales, TDB − TT, `julianDate` | Into the binding; its synchronous form before the module loads stays the binding's own code, checked against CS-1927's record | Ported from ERFA's routines (`crates/frames/src/erfa/`, ERFA's license) and 2.0's code; no third-party crate | Nothing parsed | Small; loaded with any time use |
| `LeapSeconds` | Into the binding; built-in table embedded | As above | IERS's `Leap_Second.dat` is text from outside: the crate's reader is bounded (CS-1927) | Small |
| `Interval`, `IntervalSet` | Into the binding | 2.0's code | None | Small |
| `icrfToFixed`, `greenwichSiderealTime`, the analytic Sun and Moon | Into the binding | 2.0's code | None | Small, analytic: no series |
| `Clock` | No: stays in `@cesium/time` (12.4 A, 5.3) | n/a | n/a | n/a |
| Time-zone formatting | No: it rests on the platform's `Intl`, which other bindings don't have. It stays in `@cesium/time` (12.4 A, 5.3) | n/a | n/a | n/a |

So everything in `@cesium/time` past the tables moves, but its clock and its formatting.

### 9.2 `@cesium/crs`

| Part | Moves? | No-MPL | CS-1792 | Globe-only |
| --- | --- | --- | --- | --- |
| Projections and reprojection math | Into the runtime: proj4rs plus closed forms (CS-1823, CS-1827) | proj4rs's license wasn't read for this note (_unverified_); its review checks it before it's added | proj4rs's review before it's added | Loaded on first CRS use, not by a globe-only Viewer |
| The EPSG registry | No: a provider's (PROJ's `proj.db`, or the host's catalog) | Data under IOGP's terms, with the provider | n/a: never parsed by the runtime | Never loaded by a globe-only Viewer |
| Grid-based datum shifts and geoid grids | Evaluation into the runtime; the grids from the host through the seam | Data, each under its own license | Decoding GTX and the GeoTIFF form is reading untrusted input: the runtime does it through reviewed crates under CS-1792, as a sandboxed job (12.6 A), with one TIFF reader shared with CS-1807's tiles | Loaded only with a grid |
| PROJ's role | A provider: resolves definitions and operations, supplies grids, and evaluates an operation only when the host opts in (12.2 B) | PROJ and proj.js MIT; its build's linked libraries to check (7.6); it ships from the runtime repository (12.3 B), not linked into the module | Never inside the runtime's module | Never loaded by a globe-only Viewer |
| Engineering reference frames (site transform, operation, geoid fallback, grid factors, alignments) | Into the runtime | 2.0's code | Definitions arrive resolved; WKT is parsed by the provider, not the runtime | Loaded on first CRS use |
| Tidal datums | Evaluation into the runtime; NOAA's surfaces from the host (CS-1745's setup fetches them; nothing re-hosted) | Data | As grids above (12.6 A) | Only with a tidal datum |
| Snapping, design picks, tileset georeference, `engineeringPlacement`, `placeHosted` | No: engine glue in core (5.2) | n/a | n/a | n/a |

## 10. What each user gets

- **A host that embeds 1.x:** one binding with the names it uses today (section 3.1), no engine package, no `@cesium/core`, and PROJ as an optional provider package from the same repository, which it loads when its first geographic-CRS dataset arrives. Its own coordinate service plugs in as a provider. Its calls are synchronous after one async load. One risk: the runtime's module is 1,286,639 bytes (374,476 brotli) today with styling, tiles, sources and text in it, against the host's reported ~700 KB for these names. Unless CS-2013 meets R5, the host would download more than it does today.
- **1.x:** the same binding, with section 8's mapping; the glue from its types is 1.x's.
- **A native host:** the same functions through the C binding (CS-2013), and the same seam, with its providers written in its own language.
- **2.0:** re-exports of the binding under its names, through its thin packages (12.4 A), engine glue in core, and no second copy of the math to keep in step.

## 11. Calls this note makes (reversible)

Each is cheap to change before a release stabilizes it (the pre-release rule), and none was asked of the owner:

- `FrameResolver`'s contract splits: `resolve` and a route without a view in the binding; `route` with a view, `bindAnchor` and `binding` in a core extension (5.1).
- `designPoint` is math, in the binding; `engineeringPlacement` and `placeHosted` are glue while they take core's `Georeference` (5.2).
- `Body` splits: its geodetic part to the binding, its atmosphere parameters stay core's (5.1).
- The line of section 5: GPU math, the IR and the curvilinear GPU forms stay core's; horizon culling goes with tile selection.
- The surface rules of 6.1 (2.0's conventions, handles, columns, errors as values, time as one float64). Handle layout and the error classes are CS-2013's (R9, R10).
- The seam's two layers (bytes below, meaning above), its order (resolve async, bind and evaluate sync), providers as values in an ordered chain that tells "not mine" from a failure, refusals by name (section 7).
- A sync-only module interface, with the async resolve-and-fetch as a helper layer over providers in each binding package, which a host may skip (7.2).
- No module-level state in the binding (5.4).

## 12. Decisions for the owner

Each was written so the main session could file it: kind `decision`, `decider: owner`, project CS-1648; all are now answered, so they can be filed as `done` with the answers below. Each was checked with `hitld rights who` and `hitld precedent match` on 2026-12-07: the decider is the owner on the basis each names, with no precedent candidates. The question of who owns the JavaScript layer is no longer asked: the owner answered it (section 2.3). The owner answered all six on 2026-12-07; each answer is recorded as given. Decisions 12.4 and 12.6 were added after a review on 2026-12-07, and 12.5 after the owner's point of section 2.5.

### 12.1 Do the EOP table and the IAU 2006/2000A series stay embedded in cesium-runtime, or become release-pinned data behind the data seam?

_The owner answered with an amendment, not one of the options below: see the answer at the end of this section._

**Question.** CS-1824 embeds Earth orientation, leap seconds and the series in the runtime, refreshed each release. The owner's direction of 2026-12-07 says the runtime is "just the transformation stuff" and the host supplies the data. Do the EOP table and the series stay embedded, or become a release-pinned data file the host's provider serves, known to the runtime by hash, with the leap-second table staying embedded? Basis: rule change (it changes CS-1824's answer) and conflicting evidence (CS-1824's "embed everything" against the new direction). Source: this note, section 7.7.

**Options:**

- A. Embedded, as CS-1824 answered, in a part of the module (or a second module) loaded on first precise or inertial use, so the globe-only rule holds. Costs: the runtime carries data beside its math, against the new direction; a host with no time-dependent reference frames still downloads it if it loads that part; a newer table still comes through the seam.
- B. A release-pinned data file behind the seam, as CS-1925 B does for ephemerides: published with each runtime release, known by hash, served by the host's provider, refused by name when absent. The leap-second table stays embedded (small, needed by every time conversion), with newer tables bindable. Costs: a second file to host and serve per release; every viewer agrees only when it binds the default; a host with no network must ship it.
- C. Supplied by the host from any source (IERS's files), with no release-pinned default. Costs: no default; viewers agree only by chance; each host writes its own fetch.

**Recommended:** B. It follows the direction and CS-1925's pattern, keeps CS-1824's consistency for every viewer that binds the default, and leaves the module and a globe-only Viewer free of it. A keeps data in the runtime; C gives up the default.

**Answer (the owner, 2026-12-07).** The owner first asked: "how tiny is tiny? maybe we can amend the math only rule to super small data like this". They were told the sizes: leap seconds about 1.4 KB; the IAU 2006/2000A series tens of KB of fixed model coefficients that never change; EOP 2.3 MB as text or a few hundred KB packed, updated weekly. They chose "Amend: small fixed in, EOP out (Recommended)". So the rule becomes math plus small fixed tables the math can't run without; leap seconds and the series stay embedded, with a newer leap-second table still bindable through the seam; the EOP table is a release-pinned file served through the seam, known by hash and refused by name when missing. (The note's gloss: that is option B for the EOP, CS-1925's pattern.) It amends direction 2.1.

### 12.2 Who evaluates a coordinate operation a provider resolved: always cesium-runtime, or the provider when asked?

**Question.** Under the direction, PROJ resolves and the runtime transforms. A host wants PROJ pinned to a named operation "which keeps the host's existing numbers". The runtime's evaluation (proj4rs and closed forms) agrees with PROJ within a stated bound, not bit for bit. proj4rs's README calls its agreement with PROJ 9.8 "accuracy" and puts it at "up to 1e-6 m" (S7 of `cesium-runtime-shared-math.md`); that is agreement between two computations, and CS-1827's corpus test states it for the runtime. May a provider evaluate an operation itself? Basis: conflicting evidence (the direction against a host's need for PROJ's own numbers). Source: this note, sections 7.1 and 7.5.

**Options:**

- A. Always the runtime: every operation crosses as data; a step it can't evaluate is refused by name. Costs: a host's numbers move within the stated bound; a pipeline with an unsupported step (a deformation model, say) can't be used at all; and a host's own `CoordinateService` can't stay as it is, since its function-valued operations run in the provider (`packages/frames/src/coordinates.ts:102-104`): it must answer with operations as data, which breaks what the host asked to keep (section 3.3).
- B. The runtime by default; a provider may evaluate an operation instead, per operation, when the host asks or when a step is one the runtime doesn't evaluate. Such an operation is a viewer's edge (7.5), called out of the runtime per batch. Costs: two evaluation paths; the provider's module stays loaded while its operations are in use; provider-evaluated operations don't reach a native host unless its own provider evaluates them.
- C. The provider whenever it resolved the operation (PROJ keeps today's role, and a host's service stays as it is). Costs: against the direction; every viewer that uses PROJ evaluates with PROJ, so the runtime's transforms serve only built-in kinds.

**Recommended:** B. The runtime is where operations run, which the direction asks; a host that must keep PROJ's exact numbers can, by asking, with the cost stated; and a host's own service stays as it is.

**Answer (the owner, 2026-12-07):** "B: runtime, provider opt-in (Recommended)". Decision 12.5 adds its condition for warps.

### 12.3 Where does the PROJ provider ship?

**Question.** PROJ becomes one provider behind the seam. Its JavaScript provider (the loader, pins, grid catalog and resolution of today's `@cesium/crs`) has to live somewhere a host can install it without 2.0's engine. Basis: security (proj.js, PROJ and the EPSG Dataset as dependencies of whichever repository ships it) and public commitment (a package outside hosts install). Source: this note, section 7.6.

**Options:**

- A. A 2.0 package, `@cesium/crs-proj` as CS-882 named it, engine-free: it depends only on the binding's seam types. Costs: a host installs a 2.0 package on 2.0's lockstep version train beside the binding's; the seam's version must match (7.3).
- B. The cesium-runtime repository, as an optional provider package beside the binding, versioned with it. Costs: the runtime repository takes on proj.js, PROJ's pins and the grid catalog's trust chain, and a JavaScript test runner it lacks today (`docs/orchestration/cesium-runtime-move.md`, its gaps); native hosts still bring their own PROJ.
- C. No shipped provider: each host writes its own over PROJ. Costs: every host writes what 2.0 already has, against the owner's "so every users of it doesn't have to write their own".

**Recommended (this note):** A. The direction keeps providers outside the runtime; the trust chain and its tests already live in 2.0; and a host installs one engine-free package. B is the better fit if the owner reads "the runtime should provide it's own language bindings" as reaching default providers too.

**Answer (the owner, 2026-12-07), asked twice:** B, against this note's recommendation. The first answer, "B: runtime repo, optional (Recommended)", was given on a misstated premise: the owner had been told the frames, time and crs packages were already going away, which is 12.4 and not decided. Asked again the same day with the correction stated ("my claim that you'd made the packages go away was wrong; that's 12.4. My other reason holds: under A, a host that embeds 1.x installs a 2.0 package only to get PROJ."), the owner answered "Keep B: runtime repo (Recommended)".

The reason, as stated in the question the owner kept B on, is a host's dependency on the runtime alone: a host that embeds 1.x installs nothing from 2.0 to get PROJ. The PROJ provider is an optional package in the cesium-runtime repository, beside the bindings and versioned with them. The core runtime embeds no PROJ. CS-1792's review and the no-MPL rule apply to its dependencies. CS-882's `@cesium/crs-proj` name no longer applies.

### 12.4 Do `@cesium/frames`, `@cesium/time` and `@cesium/crs` stay as thin packages that re-export the binding, or go away?

**Question.** The owner's no-wrappers trial (section 2.4) says they "shrink to re-exports or go away". Going away reverses part of CS-616's record (answered 2026-11-25, its answer "`@cesium/core` and `@cesium/gltf`" given beside a proposal that named fresh packages for the rest, including these three), and both options reach owner paths (`api/surface.txt`, the packages' `package.json` and `src/index.ts`). Which? Basis: rule change (CS-616) and blast radius. Source: this note, section 5.3.

**Options:**

- A. Thin packages. Each re-exports its part of the binding under 2.0's names; `@cesium/time` keeps `Clock` and the time-zone formatting. Costs: three names and versions that add no code of their own; two import paths to one value (identity holds through re-exports, so nothing breaks, but docs must pick one). Undoing it later: deleting three packages and moving `Clock` and formatting, the same work as B is now.
- B. They go away. The umbrella's `cesium/time`, `cesium/frames` and `cesium/crs` entries re-export the binding; `Clock` moves to core and the time-zone formatting to `@cesium/ui`; `test/importBoundary.test.ts`'s six capability packages become three; `docs/design/package-map.md`, measure, ui, the umbrella and the handbook follow. Costs: the widest change, done for a trial; undoing it (if the trial brings wrappers back) means recreating the three packages, their boundary entries and their surface rows.
- C. Mixed: `@cesium/time` stays as a thin package, since it has code of its own (`Clock` and the formatting); `@cesium/frames` and `@cesium/crs`, which would hold only re-exports, go, and the umbrella re-exports their part of the binding. Costs: two rules for three packages; a reader finds `Instant` under `@cesium/time` but `Frame` only under `cesium/frames`.

**Recommended:** A. Direction 2.4 is a trial, and A is the cheaper side to undo in both directions: if wrappers return, they have homes; if the trial holds, B is a later, smaller step with the binding settled. A also keeps CS-616's names. The host imports the binding directly under every option, so this choice is 2.0's own.

**Answer (the owner, 2026-12-07):** "A: thin re-exports (Recommended)". The three packages stay as thin packages that re-export the binding, keeping CS-616's names, and `@cesium/time` keeps `Clock` and the time-zone formatting (section 5.3).

### 12.5 How does a warp draw through an operation with no GPU form?

**Question.** Under 12.2's answer a provider may evaluate an operation on the CPU when the host opts in, and some steps the runtime evaluates only through proj4rs. Neither has a form the GPU can evaluate, but the renderer tessellates warps on the fly from a GPU form and its derivatives (section 7.8). How does content warped through such an operation draw? 12.2's answer stands; this is its condition for warps. Rigid placement (one 4×4 at an anchor) is unaffected under every option. Basis: blast radius (what a host sees for warped content in every viewer with a route compiler) and novelty. Source: this note, section 7.8.

**Options:**

- A. Refused for warped drawing, by name ("operation X has no GPU form: place the content rigidly, or let the runtime evaluate it"). Picks, measurements, placement and point batches still work on the CPU. Accuracy: nothing drawn, so nothing to state. Cost: none at run time. What a host sees: a named refusal for warped or reprojected drawing through that operation.
- B. Fitted per tile on the CPU: the operation is sampled over each tile's box and fitted with 2.0's lattice of cubics, which the GPU evaluates and tessellation differentiates in closed form (`packages/core/src/scene/curvilinearFit.ts`: it refines until its error is under the view's tolerance or gives up, _checked_). Accuracy: the fit's stated error is its worst residual at 9 check points per axis per cell, an estimate between samples rather than a bound, added to the operation's own stated accuracy. Cost: provider calls per tile (an estimate: hundreds to thousands of points, from the fit's sample and check counts), a refit whenever a parameter changes, so a time-dependent operation would refit each tick. What a host sees: the content drawn, with the fit's error stated beside the operation's.
- C. Resampled once into a plain grid over the operation's area of use, then drawn as a grid shift (section 7.8). Accuracy: the resampling error, measured at check points between samples and stated; bilinear between samples. Cost: one resample per operation (memory grows with area and resolution); no per-tile work; one GPU path for grids and black boxes alike. What a host sees: as B, with one error for the whole area.
- D. Tessellated on the CPU: the operation evaluated at every vertex, the warped positions uploaded. Accuracy: exact at vertices, linear between. Cost: per-vertex CPU work and a re-upload whenever tessellation or parameters change, and it breaks the renderer's fused route, so tessellation isn't on the fly. What a host sees: correct but slow drawing.

**Recommended:** B, with A as its limit: a fit is refused by name when it misses the view's tolerance, or when the operation's parameters change per tick. B reuses machinery 2.0 already has, states its error, and keeps on-the-fly tessellation for everything the GPU can evaluate. C is the better fit if such operations cover large areas at one resolution; D gives up on-the-fly tessellation, which the owner asked for.

**Answer (the owner, 2026-12-07): A.** The owner first asked "can you give me a concrete example? i'm not sure about the tradeoffs here", was given one (a 30 km corridor in a CRS only the host's own coordinate function handles), then said: "i think A, isn't this what the khr_interactivity application function thing is for? so they can supply their function to the runtime?"

So a true black box (a provider evaluating on the CPU, or a step with no GPU form) is refused for warped drawing, by name, and the refusal names both routes: supply the function as an application curvilinear function, a KHR_interactivity graph (`docs/design/application-curvilinear-functions.md`, CS-1973 to CS-1975), or place the content rigidly. A supplied graph is held by the runtime, and 2.0's IR emits it as WGSL with its derivatives, so it tessellates on the fly. Rigid placement, picks, measurements and point batches still work through a black box on the CPU (section 7.8).

### 12.6 Who decodes grid files: the providers, binding plain grids, or cesium-runtime through reviewed crates?

**Question.** Datum-shift, geoid and tidal grids come as GTX and GeoTIFF files. Does the runtime read those formats itself, or do providers decode them and bind a plain grid that the runtime only bounds-checks and samples? Basis: security (a reader of untrusted input, and a new crate or a new provider dependency) and conflicting evidence. CS-1792 says readers use "existing, battle-tested crates wherever they exist", and TIFF crates exist. The direction of 2026-12-07 says the runtime is "just the transformation stuff", and the seam keeps bytes below and meaning above. Source: this note, sections 7.1 and 9.2.

**Options:**

- A. The runtime decodes: GTX by a small bounded reader, and the GeoTIFF form through a reviewed existing crate under CS-1792, as the ephemeris readers parse kernels the host supplies (CS-1928). Costs: a parser of a large format in the runtime, against "just the transformation"; a crate to review and keep (the owner's merge); every viewer gets one decoder and its sandbox.
- B. The providers decode, and bind a plain grid (extent, spacing, axis order, units, no-data value, float32 or float64 samples, the source's hash and credit). The runtime only checks the plain form's bounds and samples it. Costs: each provider decodes: the PROJ provider takes a JavaScript TIFF decoder (a new dependency to review and license-check) or reads grids through PROJ; a native host decodes with its own libraries; the decoding runs outside the runtime's sandbox, after the provider checks the file's pin.
- C. Both: plain grids through the seam, and a GTX reader in the runtime, since GTX is a header and an array. Costs: two ways in for one kind of data.

**Recommended:** B. It keeps the runtime to transformation math, as the direction asks, and puts format reading where the data's trust chain already is: PROJ's provider checks each grid against the PROJ-data catalog's pins before it decodes (`projPins.ts`). The renderer needs the same decoded samples to draw grid shifts (section 7.8), and under B they are one buffer both read. A is the better fit if the owner wants one decoder for every host, sandboxed. Under 12.3's answer the PROJ provider, and so its decoder, ships from the cesium-runtime repository either way.

**Answer (the owner, 2026-12-07): A**, against this note's recommendation. The owner's words: "well, eventually the runtime is going to do tileset decoding and client-side transcoding of tiles, which will likely include things like geotiffs, so i think A, right?" (confirmed right). So:

- The runtime decodes grid files through reviewed crates under CS-1792, with one TIFF reader shared by grids and tiles: CS-1807 (TIFF and cloud-optimized GeoTIFF in cesium-runtime).
- Decoding runs as a sandboxed runtime job on bytes the host fetched; the runtime still does no I/O. The decoded grid is the buffer both the CPU and the GPU sample (7.8).
- It lands in the one runtime module (CS-2013's decision 15.3, answered D: one module now, split later). If a later split comes back to the owner, the TIFF reader moves with tile decoding (CS-1807), and a page that samples grids loads that module.
- It amends direction 2.2's wording (section 2.2).

## 13. Build items for the main session to file

All `proposed`. Each header for the main session: source CS-2012's note (this file), 2026-12-07; why now: the move of cesium-runtime into its own repository (CS-1779) decides where each layer lives; decider: the owner, through the decisions named.

| # | Kind | Project | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | work | CS-1648 | cesium-runtime's data seam: providers for CRS definitions, resolved operations as data, grids and reference-frame data, bound by hash with each refusal naming what is missing, and no I/O in the runtime | CS-1929 |
| 2 | work | CS-1648 | Grid steps in cesium-runtime: grid files bound through the seam, decoded by a sandboxed runtime job through CS-1807's reviewed TIFF reader and a bounded GTX reader, sampled for datum shifts, geoid heights and NOAA's tidal surfaces, checked against PROJ | item 1, CS-1827, CS-1807 |
| 3 | work | CS-1648 | The binding's frames, time, CRS and math surface (`docs/design/frames-time-crs-runtime-api.md`, section 6) in 2.0's conventions, with the synchronous per-call math and `Instant` before the module loads, checked against the crates' vector records | CS-2013, CS-1930, CS-1932 |
| 4 | work | CS-615 | @cesium/core's non-rendering math leaves core for the runtime's binding: vec3, mat4, Ellipsoid, Cartographic, local reference frames, constants, Body's geodetic part and the georeference CPU forms, with core and the umbrella importing and re-exporting them | item 3 |
| 5 | work | CS-1648 | @cesium/core's engine glue over the binding: the resolver and anchor binding, the per-tick batched placement, placementOf, worldTransformFrame, picks in reference frames, sky inputs and rigs, taking the runtime's handles and types (CS-1931 rescoped) | item 3, CS-1931 |
| 6 | work | CS-615 | @cesium/core takes crs's engine glue: snapping, design picks and tileset georeference, over the binding's CRS types | item 3 |
| 7 | work | CS-615 | A side-effect and size check for the binding's surface: a host-shaped page that imports section 3.1's names loads no 2.0 engine module, none of core's sideEffects modules and no runtime module before first use, keeps no module-level registry, and records its size | item 3 |
| 8 | work | CS-1648 | The PROJ provider as an optional package in the cesium-runtime repository, beside the bindings and versioned with them (12.3 B): proj.js, PROJ's pins and the grid catalog's trust chain moved from 2.0, a JavaScript test runner for it, grids never in the repository but through the seam, its default grid source Cesium's fork of OSGeo's PROJ-data pinned by its catalog's SHA-256 with each addition's license checked (7.6), EPSG codes, WKT and pinned pipelines resolved to operations as data, grid files with their pins and credits (the runtime decodes them, 12.6 A), "not mine" told apart from a failure, lazy or up-front loading, a precompiled module, offline from host-served bytes, and its linked libraries' licenses checked against the no-MPL rule | item 1, CS-2013, CS-882 |
| 9 | work | CS-1648 | The reference-frame data provider (12.1's answer): the EOP table as a release-pinned file served through the seam, known by hash and refused by name when missing; newer leap-second tables; the default ephemeris package | item 1, CS-1828 |
| 10 | work | CS-615 | @cesium/time, @cesium/frames and @cesium/crs become thin packages that re-export the binding under 2.0's names (12.4 A), @cesium/time keeping Clock and the time-zone formatting; the import-boundary test's REEXPORTS, api/surface.txt, docs/design/package-map.md and the handbook's package and Georeference tabs follow | items 4, 5, 6 |
| 11 | work | CS-615 | The globe-only check reads cesium-runtime's module: scripts/checkBundle.mjs searches the emitted .wasm for the EOP parser and the DAF reader, not only the JavaScript chunks, and lets the X, Y and s series through, as the amended rule allows (R4); the series' size in the module is measured when CS-1828 builds it | none; CS-1828 and CS-1930 need it |
| 12 | work | CS-1648 | Warps through operations with no GPU form refused by name (12.5 A), the refusal naming both routes: supply the function as an application curvilinear function (a KHR_interactivity graph), or place the content rigidly; rigid placement, picks, measurements and point batches still work on the CPU | CS-1932, CS-1975 |

Items 7 and 11 sit in `scripts/checkBundle.mjs`; item 7's page goes beside the time-only and frames-only pages (which today check only for core's renderer, `checkBundle.mjs:765-805`, _checked_); whether the runtime repository runs its own copies is CS-2013's. Item 11 has no needs: it can land before the series reach the module, and should.

### 13.1 Notes for existing items (this branch edits none of them)

- **CS-1931** (`@cesium/frames` over the runtime): rescoped by item 5. With no wrappers, core's camera layer calls the binding, with `@cesium/frames` a thin package that re-exports the binding (12.4 A).
- **CS-1807** (TIFF and cloud-optimized GeoTIFF in the runtime): its TIFF reader also decodes grid files (12.6 A); item 2 needs it.
- **CS-1827** (reprojection in the runtime): its operations arrive through the seam as data (item 1); "the runtime takes the resolved definition from the host" already says so.
- **CS-882** (PROJ behind a seam): PROJ becomes the provider of item 8, an optional package in the cesium-runtime repository (12.3 B); the `@cesium/crs-proj` name no longer applies.
- **CS-1001** (the shared internal package): shrinks; the math leaves for the binding (5.3).
- **CS-1828** (IAU 2006/2000A in the runtime): its tables follow 12.1's answer (the series embedded, the EOP table through the seam, not embedded as CS-1824 had it), and it needs item 11, since the time side channel's crate is already in the module and the series would reach it with CS-1828.
- **CS-1930** (the graph's exports): needs item 11 too.
- **CS-1439** (1.x as a viewer): 1.x calls the binding directly; section 8 is the mapping on offer.
- **CS-1471** (a host-shaped fixture): section 3's call list is a host-shaped corpus it can use.
- **CS-2013** (the bindings): section 6.7's requirements R1 to R11.
- **CS-102** (the API review): the binding's names become 2.0's public API through the re-exports.
- **`transform-graph.md`'s owners and its plan:** grid sampling in the vertex stage (binding a plain grid as storage or a texture) and tessellation that sees a grid's cell edges are theirs (section 7.8).
- **`docs/design/package-map.md`** (CS-834's map, not an item): its capability packages, decision 1 and the rule that replaces `layerOf` change with item 4 and 12.4 A's re-exports; item 10 updates it.

## 14. The handbook

One fact corrected: the runtime module's brotli size in `handbook/src/tabs/architecture.tsx`, from 374,945 to 374,476 bytes, as the committed `cesium_runtime.size.json` on main reads after CS-1957's rebuild. Otherwise not changed here: nothing built changes yet. The handbook describes the runtime's built state (`handbook/src/tabs/architecture.tsx`, "The styling runtime") and 2.0's packages; item 10 updates the package and Georeference tabs for the thin re-export packages, and items 3 to 5 update the architecture tab's runtime section as they land.

## 15. Sources

No outside web sources were read for this note. Outside facts come through:

- CesiumJS 1.x, `origin/main` at `fb2ea23765` (this repository's remote, the public CesiumJS repository), read with `git show` on 2026-12-07: `packages/core/package.json`, C/`JulianDate.js`, C/`Matrix4.js`, C/`Ellipsoid.js`, C/`FixedFrameTransforms.js`, E/`Core/Transforms.js`, E/`Core/CelestialFrameTransforms.js`.
- `docs/design/cesium-runtime-shared-math.md`'s sources S7 and S8 (proj4rs, read 2026-12-04).
- The host requirements (section 3), as given by the chief of staff on 2026-12-07.

## 16. Not decided here

- **How the bindings are built:** generators or hand-written bindings, testing, versioning and packaging per language, and WebAssembly throughout (loading, precompiled modules, workers, bundlers, CSP, size, memory and traps). CS-2013 owns it. This note names its inputs (6.7, R1 to R11): synchronous calls on the main thread, synchronous small parts before the module loads, a precompiled module, the globe-only rule's lazy loading, 2.0's conventions, and a math-only host paying for math only.
- **The tessellation algorithm and the GPU route functions:** `transform-graph.md` (its tessellation spike, the route compiler, the df64 center pass), the frames note's section 4.5 and CS-1932. Section 7.8 says only who computes what and what form crosses to the renderer. Binding a grid in 2.0's IR for the vertex stage is theirs too.
- **The graph's internals, the tick query and the crossing:** `docs/design/frames-graph-in-cesium-runtime.md`, CS-1929 to CS-1932.
- **The projection math's crate choice:** CS-1827, after CS-1792's review.
- **How 1.x adopts the binding in its own repository,** and its team's schedule: CS-1439 and the 1.x team. Section 8 offers the mapping.
- **How 1.x draws an unexaggerated dataset:** 1.x's rendering, out of scope.
- **The runtime's other scope** (styling, tiles, sources, text): their own designs. The "runtime is math" direction is read here for frames, time, CRS and core's non-rendering code only.
- **What else `@cesium/measure` becomes,** beyond importing the thin packages.
- **Which module the TIFF reader lands in:** the one runtime module (CS-2013's 15.3 D); it moves with tile decoding if a later split comes back to the owner.
- **The new repository's own tracker, license and release delivery:** the owner's at the move (`docs/orchestration/cesium-runtime-move.md`).
