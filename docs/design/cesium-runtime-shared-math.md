# What else cesium-runtime shares across viewers: math first (design note, 2026-12-04)

**What this holds:** The design CS-1783 asks for. It lists what every viewer re-implements and would gain from one shared implementation in cesium-runtime: math first (ellipsoids, geodesics, transforms, projections, intersections and bounding volumes, sections 4 to 8), then other candidates the reading found (section 9). For each it says what 2.0, CesiumJS 1.x and Cesium Native have today, what moving it costs (WebAssembly calls on hot paths, precision, size), and what this note recommends. The decisions for the owner are written out in section 11 so the main session can file them as they stand. **The note settles none of them, and nothing here is built.**

**Read first:** "At a glance" (section 1), "What sharing buys, and what it doesn't" (section 3), the decisions (section 11) and "Not decided here" (section 14).

**What it read.**

- This repository: main at `9786d635a6`, 2026-12-04. A claim about it is marked _checked_ (read on that commit, in the file named) or _unverified_.
- CS-1643's branch, `hitld/CS-1643-runtime-tree-writers` at `e121ee4822` (the runtime's math module and pxfm), and CS-1755's, `hitld/CS-1755-transcoder-design` at `71efa59d12` (`docs/design/outside-sources-in-cesium-runtime.md`), both read with `git show`, neither merged when read.
- The owner's answers on CS-1787 to CS-1793, dated 2026-12-05 in the items, read on 2026-12-04 in the main checkout's working copy, where they were not yet committed.
- CesiumJS 1.x: `origin/main` at `3a48f70a49` (this repository's remote, fetched 2026-12-04), read with `git show`. 1.x's facts cite its files and lines at that commit in place. Most of its math moved on that branch from `packages/engine/Source/Core/` to its own package, `packages/core/Source/` (`@cesium/core` 0.1.3, "Math, geometry, time, and utility primitives for CesiumJS.", `packages/core/package.json:2-4`; CHANGES.md:128, deprecating the engine's exports for removal in 1.150). Below, **C/** means `packages/core/Source/` and **E/** means `packages/engine/Source/`.
- Cesium Native: `main` at `7564c75` (S1), the commit CS-1457's note read, cloned on 2026-12-04 and read without building or running anything. Its facts cite its files and lines at that commit in place, under **N/**.
- Outside facts cite a source in section 13 by number (S1, S2…), with the URL, the section and the date read. "Can't tell" means the sources read don't say.

**Marks on each part:**

- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 11.

**Its inputs:**

- CS-1783's done-when, and CS-1777's answer (the owner, 2026-12-04): the runtime's starting scope is styling, tile decoding, tile selection and client-side tile transcoding, "plus whatever else might be helpful to share (math libraries?) across viewers". For planning, the Cesium Native team adopts cesium-runtime, under a thin Native shell or as a replacement for Native in the plugins.
- CS-1778's answer: no shader code goes through the runtime to any renderer, 1.x included; generated WGSL kernels for 2.0 stay allowed. How Native changes, and how the plugins use it, is a parallel project: this note says what the runtime would offer, and asks nothing of those teams.
- CS-1779's answer: a C interface over the same job types and plain-data payloads as the WebAssembly module; the interface, the payload formats and the styling languages each carry their own version.
- The answers of 2026-12-05 (section 2.1).
- CS-1414's answer: the runtime's CPU evaluators agree bit for bit through pxfm, with CORE-MATH as the test oracle, and the GPU stays free. CS-1643 built that module (section 3.2).
- AGENTS.md, "Wording": a stated accuracy never claims more than its inputs support. Agreement between two computations is neither precision nor accuracy, and this note keeps the three apart.

## 1. At a glance

| Candidate | What the runtime would hold | Recommendation | Status | Where |
| --- | --- | --- | --- | --- |
| Ellipsoids | Geodetic and geocentric conversion, surface normals, the foot of a point, any body's radii | In the runtime's own math crate, used inside its jobs; each viewer keeps its per-call math, checked against the runtime's by one vector record | Open (11.1) | 4 |
| Geodesics and rhumb lines | Inverse and direct geodesics, rhumb lines, arc subdivision | In the same crate, by Karney's algorithm, through a reviewed crate or a port | Open (11.2) | 5 |
| Local frames and matrices | East-north-up and the other local frames, heading-pitch-roll | In the same crate | Open (11.1) | 6.1 |
| Celestial reference frames and time | ICRF to Earth-fixed, Earth orientation, leap seconds | Only as far as the time side channel needs them, with the tables passed in by the host | Open (11.4) | 6.2 |
| Projections and reprojection | Geographic, Web Mercator, transverse Mercator, Lambert conformal conic; PROJ | The closed forms the readers and protocols need; no general reprojection yet | Open (11.3) | 7 |
| Intersections and bounding volumes | Ray tests, spheres, boxes, regions, S2 cells, culling | They go where tile selection goes, which CS-1649 decides | Not decided here | 8 |
| Tiling schemes and tile addressing | Quadtrees, tile matrices, implicit availability | With CS-1809 (protocols) and CS-1649 (selection) | Already planned | 9.1 |
| Triangulation and densification | Ear clipping, edges densified along the ellipsoid | Already in the transcoder's plan (CS-1755) | Already planned | 9.2 |
| Attribute decoding | Oct-encoded normals, quantization, zigzag | With the decoders (CS-1649, CS-1790) | Already planned | 9.3 |
| Geoid heights | EGM96 grids | Not now: no runtime job needs one yet | Design | 9.4 |
| Geometry generators | Ellipses, corridors, walls and the rest | The styling runtime's generators (its section 4.4), not a math question | Already planned | 9.5 |
| 2.0's transform graph | Curvilinear maps with GPU forms | Stays 2.0's: its GPU half is shader code | Design | 9.6 |

The one-line answer: **put the math the runtime's own jobs need in one crate of the runtime, and share it with viewers through those jobs, not as per-point calls.** That is where sharing buys agreement at no extra boundary crossing, and it is most of what every viewer re-implements.

## 2. The setting

### 2.1 What the owner's answers set

Every candidate is placed within these. Where a candidate touches one, its section says so.

- **One decoded-tile interface** (CS-1787): each runtime job returns a glTF-shaped structure in buffers, a float64 origin per tile, and optional float64 source columns. Positions are float32 relative to the origin, "about a millimeter across a 10 km tile". Making that origin and those columns is ellipsoid math in the runtime (section 4).
- **One pipeline:** 3D Tiles and every transcoded source share selection, cache, budget and request queue (noted on CS-1649 and CS-1651). Bounding volumes and culling go with selection (section 8).
- **All time data in a side channel** (CS-1788), evaluated at the scene time for every viewer (CS-1804). Time and reference frames touch it (section 6.2).
- **Writing tiles to files is a non-goal;** serialization is a test aid for the validator only (CS-1788).
- **Imagery and terrain move in stages** (CS-1790): decoders first, then protocol logic as jobs (CS-1809). Projections and tile matrices touch it (sections 7 and 9.1).
- **Readers use battle-tested crates,** each reviewed for security (CS-1792); the browser runs them sandboxed, and how a native host does is open (section 10.3). A math crate gets the same review before it is added, and adding one is the owner's merge (sections 5 and 7). _Design:_ CS-1792 answers which code readers may use; applying its review to a math crate is this note's reading.
- **No shader code through the runtime to any renderer** (CS-1778, CS-1793: viewer-specific code stays out of the runtime, and its output is renderer agnostic; generated WGSL for 2.0 stays allowed). Math moves as CPU code only; a GPU form of it stays with the viewer that draws it (section 9.6).

### 2.2 What makes a good candidate

- **Results must agree across viewers.** A tile one viewer selects and another skips, a style filter that flips, a snap that lands a millimeter apart: these are what users see when two engines compute the same thing two ways.
- **A runtime job already needs it.** Math used inside a job costs no extra crossing: the job crosses once per tile or batch, whatever math runs inside it.
- **It costs most to write and test three times.** Geodesics, Earth orientation and the bounding-volume tests each have careful special cases.
- **It is not a per-call hot path in a viewer's own loop.** A camera update, a pick or a per-draw transform calls math many times per tick, one point at a time; a call into WebAssembly for each costs whatever a crossing costs (section 10.1).

## 3. What sharing buys, and what it doesn't

### 3.1 Agreement, precision and accuracy

Three different properties, kept apart here:

- **Precision** is how finely a value is held: float64 everywhere in the CPU math below; float32 offsets from a float64 origin in the decoded tile (CS-1787).
- **Accuracy** is how close a result is to the true value, stated against a reference (CORE-MATH for transcendentals, GeographicLib for geodesics, PROJ for projections).
- **Agreement** is whether two computations give the same bits, or results within a stated bound. Two viewers can agree and both be wrong.

One implementation in the runtime buys agreement between the viewers that call it. It buys accuracy only if that implementation is the accurate one, which is why each section below names its reference.

### 3.2 Where the bits come from

- **`+ - * /` and `sqrt`** are correctly rounded by IEEE 754 in JavaScript, C++ and Rust alike, so in JavaScript and Rust the same operations in the same order give the same bits. In C++ a compiler may fuse `a*b+c` into one multiply-add unless told not to (`-ffp-contract=off`), so for C++ that holds only with the flag. The runtime's math module says so and leaves them out of pxfm (`cesium-runtime/crates/style-tree/src/math.rs`, its header, on CS-1643's branch).
- **Transcendentals differ by platform.** In JavaScript, `Math.exp`, `Math.atan2` and the rest return "an implementation-approximated Number value" (S2, §21.3.2.14 and §21.3.2.8), a facility that "defers its definition to an external source while recommending an ideal behaviour" (S2, §4.2). Rust's own `f64` methods "call each platform's `libm`, which differ between a native and a WebAssembly build" (`math.rs`, its header, CS-1643's branch). Native calls `glm::atan`, `glm::asin`, `glm::sin` and `glm::log` (N/`CesiumGeospatial/src/Ellipsoid.cpp:58-59`, N/`CesiumGeospatial/src/WebMercatorProjection.cpp:78-90`); glm isn't vendored in the tree read, so whether those reach the platform's `libm` is can't tell from it. A search of Native for a statement on reproducibility, and for floating-point flags (`ffast-math`, `fp:fast`, `fp-model`, `ffp-contract`) in its CMake files, found none, so the compiler's defaults apply (Clang's and GCC's may fuse operations on arm64). Native's bit agreement on plain arithmetic is therefore can't tell.
- **The runtime's math module** routes every transcendental through pxfm, pinned at `=0.1.30` (`crates/style-tree/Cargo.toml`, CS-1643's branch). What has been checked: a native arm64 build and a wasm32 build agree bit for bit at 4,473 recorded vectors (about 186 per function), with two recorded differences from CORE-MATH. A seeded run (CS-1812: 2,048 inputs for each of 40 groups, 81,920 results, through the elementary and the geodetic functions) adds native x86_64 under Rosetta, with and without SSE4.1: they agree with arm64 and wasm32 bit for bit, after one fix (`pow(±0, y)` and `pow(±infinity, y)`, where pxfm's odd-integer test differs by target). pxfm still picks a fused or unfused multiply-add at compile time and, on x86, some functions' paths at run time, and Rosetta shows no AVX or FMA; so those paths are checked only on a real x86_64 CPU (CS-1813 will add the seeded record and the cross-build to CI; no real x86_64 CPU with AVX and FMA has run them yet). "Bit for bit across every viewer" is true at those inputs for those targets, and can't tell elsewhere.

What follows: **math moved into the runtime agrees across viewers as far as the runtime's own builds agree,** which today is checked for arm64 and wasm32 at recorded vectors. Math left in each viewer agrees only within whatever bound a test states. 2.0 already tests its bounding volumes against 1.x within 10⁻⁹ × max(1, |scale|) (`test/volumes.test.ts:59-62`, _checked_): relative above a scale of 1, an absolute 10⁻⁹ in the values' units below it. That is a bound, not bit agreement.

## 4. Ellipsoids

### 4.1 Today

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| Where | `packages/core/src/math/ellipsoid.ts` (_checked_); a second foot of a point in `georeference/ellipsoid.ts` (`FOOT_STEPS = 5`, line 19, _checked_), unrolled as source text for the transform graph's IR (its header) | C/`Ellipsoid.js`, C/`scaleToGeodeticSurface.js` | N/`CesiumGeospatial/include/CesiumGeospatial/Ellipsoid.h`, N/`CesiumGeospatial/src/Ellipsoid.cpp` |
| WGS84 | 6378137.0, 6378137.0, 6356752.3142451793 (`ellipsoid.ts:39-43`); the same radii written again in `horizon.ts:10`, `scene/curvilinearForms.ts:27` and `transforms/routeCases.ts:65` in `packages/core/src` (_checked_) | The same literals (C/`Ellipsoid.js:762-764`) | The same literals (N/`Ellipsoid.cpp:17`) |
| Other bodies | `MOON`, a sphere of 1,737,400 m (`ellipsoid.ts:46`) | `MOON` (C/`Ellipsoid.js:780-786`, from `CesiumMath.LUNAR_RADIUS`, C/`Math.js:183`), `MARS` (C/`Ellipsoid.js:795`), `UNIT_SPHERE` | `UNIT_SPHERE`; any radii through the constructor (N/`Ellipsoid.h:62,70`); no named Moon or Mars |
| Cartesian to geodetic | 1.x's Newton iteration onto the surface, stopping when the residual is under 10⁻¹² (`ellipsoid.ts:136-185`), **plus a height correction** for the last step it skips: its comment says the foot "can sit up to 3 micrometers off the ellipsoid", and that with the correction "the height is then within 2 nanometers of an exact reference" over 400 sampled points (`ellipsoid.ts:115-123`) | The same Newton iteration, stopping at `EPSILON12` (C/`scaleToGeodeticSurface.js:135`), with no iteration cap and no height correction (C/`Ellipsoid.js:445` onward) | The same Newton iteration, stopping at `Epsilon12` (N/`Ellipsoid.cpp:120-146`), with no iteration cap and no height correction (N/`Ellipsoid.cpp:47-63`) |
| Transcendentals | JavaScript's `Math` (`ellipsoid.ts`, `Math.atan2`, `Math.asin`) | JavaScript's `Math` (C/`Ellipsoid.js:456-457`) | glm (N/`Ellipsoid.cpp:58-59`) |

So the three share one algorithm, written three times, and have already drifted: 2.0's heights differ from 1.x's and Native's by up to the few micrometers its comment names, by design. And 2.0 holds two feet of a point and four copies of WGS84's radii itself.

### 4.2 The cost of moving it

- **Hot paths.** The decoded tile's float64 origin and source columns (CS-1787), the transcoder's readers (CS-1755, section 3.2: positions in EPSG:4979, degrees and meters), the client tiler (CS-1796) and the protocol jobs (CS-1809) all convert between geodetic and Earth-fixed coordinates inside a job. There the math is free of crossings. 2.0's own per-call uses (the camera, picks, `streaming/volumes.ts`) would each pay a crossing per call if they called the runtime; this note doesn't propose that (section 10.1).
- **Precision.** Unchanged: float64 throughout. The runtime would take 2.0's algorithm with its height correction, its `atan2` and `asin` through the math module, and a bounded iteration count, since jobs run on untrusted input (CS-1792). _Design._
- **Size.** Small: a few hundred lines, beside pxfm, which the runtime already carries. Its bytes: can't tell until built (section 10.2).

### 4.3 Recommended

**In the runtime's math crate, used inside its jobs; 2.0 keeps its TypeScript for per-call use, and one vector record checks both** (decision 11.1, A). The record is the same kind CS-1643 made for transcendentals: inputs and the runtime's outputs, read by a Rust test and a TypeScript test, so a drift between the two shows up as a failed test, not as a viewer's millimeter. 1.x and Native keep theirs, and the parallel project can take the runtime's.

## 5. Geodesics and rhumb lines

### 5.1 Today

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| Geodesic | Karney's algorithm through `geographiclib-geodesic` 2.2.0, an npm dependency of `@cesium/measure` (`packages/measure/package.json:36`; `packages/measure/src/surface.ts:1-2, 58-62`, _checked_), for distances and azimuths only | Vincenty's inverse formula (`vincentyInverseFormula`, C/`EllipsoidGeodesic.js:110`), its loop ending at `EPSILON12` with no iteration cap (C/`EllipsoidGeodesic.js:145-188`); interpolation along it by a series (C/`EllipsoidGeodesic.js:389, 405`) | None: a search for `geodesic`, `rhumb`, `vincenty`, `karney` and `GeographicLib` over Native's sources found none. `SimplePlanarEllipsoidCurve` produces points "on an ellipse that lies on a plane that intersects the center of the earth" (N/`CesiumGeospatial/include/CesiumGeospatial/SimplePlanarEllipsoidCurve.h:13-16`), which is not a geodesic |
| Rhumb line | None found (a search for `rhumb` and `loxodrome` in `packages/`, _checked_) | C/`EllipsoidRhumbLine.js` (class at line 383) | None |
| Arc subdivision | None for geodesics; fills subdivide edges to a 100 m chord tolerance (`docs/design/vector-seam.md`, section 6.2, _checked_) | `ArcType` (`NONE`, `GEODESIC`, `RHUMB`, C/`ArcType.js:15-31`); C/`PolylinePipeline.js` `generateArc` (329), `generateRhumbArc` (433) | None |

### 5.2 The cost of moving it

- **Hot paths.** None in a viewer's tick. Inside the runtime: CZML's polylines carry an `arcType` (1.x reads it, E/`DataSources/CzmlDataSource.js:473`), and KML's and GeoJSON's long edges need densifying to follow the ellipsoid (CS-1755, section 6.3). So the transcoder needs geodesics and rhumb lines whatever is decided about sharing them.
- **Precision and accuracy.** Karney's and Vincenty's methods are different algorithms, so 1.x and a Karney-based runtime will disagree; by how much, and where Vincenty's uncapped loop is slow to converge, this note didn't read a source for: can't tell. 2.0's `@cesium/measure` already uses Karney's, so the runtime and 2.0 would agree in algorithm.
- **Size and trust.** `geographiclib-rs` 0.2.7 is "A port of geographiclib in Rust.", MIT, about 25 million downloads (S3); its README calls it "A subset of geographiclib implemented in Rust" and compares only speed with the C library (S4). Whether that subset includes rhumb lines: can't tell (S4 doesn't say); if it doesn't, rhumb lines are a port under option A either way. It would get CS-1792's review (maintenance, advisories, unsafe code, fuzzing, license, wasm32 build) before it's added, and its transcendentals would need routing through the math module, or it gives up CS-1414's agreement (can't tell how, before reading its code). Its bytes: can't tell until built.

### 5.3 Recommended

**Karney's algorithm in the runtime's math crate, with rhumb lines** (decision 11.2, A): through `geographiclib-rs` if its review passes and its transcendentals can be routed through the math module, else a port, checked against GeographicLib's results. 2.0's `@cesium/measure` keeps its npm package for per-call measurements, checked against the same record.

## 6. Transforms

### 6.1 Local frames and matrices

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| East-north-up and others | `eastNorthUpToFixedFrame`, which "Matches 1.x `Transforms.eastNorthUpToFixedFrame`, including the pole and center special cases" (`packages/core/src/math/transforms.ts:14-21`, _checked_) | C/`FixedFrameTransforms.js`: `localFrameToFixedFrameGenerator` (124), `eastNorthUpToFixedFrame` (295) and three more frames, `headingPitchRollToFixedFrame` (397) | `GlobeTransforms::eastNorthUpToFixedFrame` (N/`CesiumGeospatial/include/CesiumGeospatial/GlobeTransforms.h:34-36`), with the origin and pole cases (N/`CesiumGeospatial/src/GlobeTransforms.cpp:16-38`); `LocalHorizontalCoordinateSystem` with any axis directions (N/`.../LocalHorizontalCoordinateSystem.h:19-27`) |
| Vectors and matrices | Float64 typed arrays (`math/vec3.ts`, `math/mat4.ts`, _checked_) | JavaScript numbers in `Cartesian3`, `Matrix3`, `Matrix4`, `Quaternion` (C/`Cartesian3.js:32`, C/`Matrix4.js:99`) | glm 1.0.3, almost all double precision (N/`ThirdParty.json:45-47`; `glm::dvec3` and `glm::dmat4` across its headers) |
| Splitting for the GPU | `splitDf64`, `splitVec3` (`math/transforms.ts:62-87`) | `EncodedCartesian3`, a high and low split at multiples of 65,536 (C/`EncodedCartesian3.js:64-66`) | None: the integrations draw relative to their own origins |

**Recommended:** local frames go in the math crate beside the ellipsoid (decision 11.1): they are a few lines, and a decoded tile's origin and a placed model's local frame need them. Vector and matrix types don't cross: each viewer keeps its own (glm, typed arrays), and the runtime's payloads stay plain arrays (CS-1779). Whether the runtime uses a vector crate inside (`glam` 0.34.3 has double-precision types behind its `f64` feature, S5, and would get CS-1792's review first) or its own few functions is a call for the item that builds it, after CS-1792's review. GPU splits stay each viewer's, since they serve its shaders and only 2.0 draws with them (CS-1778, CS-1793).

### 6.2 Celestial reference frames and time

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| ICRF to Earth-fixed | `@cesium/frames`: IAU 2006/2000A with Earth orientation parameters, which "Throws past the EOP table's predictions" (`packages/frames/src/itrfEdge.ts:1-16`, _checked_), with stated accuracies (`frameAccuracy.ts`) | `computeIcrfToFixedMatrix` from IAU 2006 XYS tables and EOP (E/`Core/CelestialFrameTransforms.js:245, 421`; E/`Core/Iau2006XysData.js:7-8`); TEME with UTC "as an approximation of UT1" (E/`Core/CelestialFrameTransforms.js:100`) | None: a search for ICRF, TEME, nutation, precession, sidereal, inertial and Julian found none |
| Time | `@cesium/time`: instants, a leap-second table with an expiry (`packages/time/src/leapSeconds.ts`), TDB from ERFA's `eraDtdb` (`packages/time/src/erfa/dtdb.ts:1-2`) | `JulianDate` with 28 leap-second entries, the last for 2017 at 37 s (C/`JulianDate.js:1201-1229`) | None |

**Where the runtime meets it.** CZML positions may be in an inertial reference frame (CS-1755's note, section 5.3, on its branch), and 1.x turns them into Earth-fixed positions through `computeIcrfToCentralBodyFixedMatrix` (E/`DataSources/PositionProperty.js:118-123`; E/`Core/CelestialFrameTransforms.js:53-62`). When the XYS data isn't loaded, that falls back to the TEME pseudo-fixed matrix, with UTC standing in for UT1 (line 100). That matters for decision 11.4 C. The time side channel's evaluator (CS-1804) gives values "for every viewer". If it returns inertial positions as they are, each viewer converts them with its own frames, and Native has none. If it converts them, the runtime needs Earth orientation and leap seconds.

**Recommended:** **the conversion in the runtime, with its tables passed in by the host** (decision 11.4, B): the runtime does no I/O, so the EOP table and the leap-second table are inputs, as 2.0's `@cesium/frames` data is today. _Design._ The ephemerides and the rest of `@cesium/frames` (SPK files, other bodies) stay 2.0's: no runtime job needs them, and if CS-1778's spike of 2.0 on a native WebGPU succeeds, our native viewer is 2.0 itself and has them already. If the spike fails, CS-1778's fallback is a Rust viewer on wgpu, which has no `@cesium/frames`.

## 7. Projections and reprojection

### 7.1 Today

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| Map projections | Closed forms as transform-graph edges: Web Mercator (`georeference/webMercator.ts`), transverse Mercator by Karney's 6th-order series, "the one PROJ's `etmerc` uses" (`georeference/transverseMercator.ts:1-3`), Lambert conformal conic (`georeference/lambertConformalConic.ts`), geographic and geocentric (`georeference/geocentric.ts`), all _checked_ | `GeographicProjection`, `WebMercatorProjection` "using the spherical (rather than ellipsoidal) equations" (C/`WebMercatorProjection.js:13-15`); no other `MapProjection` | `Projection`, a variant of `GeographicProjection` and `WebMercatorProjection` (N/`CesiumGeospatial/include/CesiumGeospatial/Projection.h:25`), the latter spherical too (N/`.../WebMercatorProjection.h:15-20`) |
| General reprojection | PROJ 9.7.1 through proj.js's builds: WebAssembly in the browser and a native binding in Node, loaded on demand, pinned and hash-checked, with grids from an explicit catalog (`packages/crs/src/engineering/proj.ts:1-30`, _checked_) | None (no PROJ or proj4 dependency found) | None; its iTwin client says "Only a WGS84 CRS is currently supported." (N/`CesiumITwinClient/include/CesiumITwinClient/GeospatialFeatureCollection.h:28`) |
| Tiling schemes | `TilingScheme.webMercator` and `.geographic` (`globe/TilingScheme.ts`, _checked_) | `GeographicTilingScheme`, `WebMercatorTilingScheme` (E/`Core/`) | `QuadtreeTilingScheme`, `OctreeTilingScheme` (N/`CesiumGeometry/include/CesiumGeometry/`) |

### 7.2 Where the runtime meets it

- The readers convert only what their format defines and refuse other CRSs by name; a GeoParquet file in another CRS is refused "until one exists" (CS-1755's note, sections 4.4 and 4.8, on its branch).
- The protocol jobs (CS-1809) need Web Mercator and geographic tile matrices, and the texture transform from an imagery tile onto a terrain tile, which Native computes per projection today (`createRasterOverlayTextureCoordinates`, N/`CesiumRasterOverlays/include/CesiumRasterOverlays/RasterOverlayUtilities.h:60-85`).

### 7.3 The costs of each way

- **Closed forms only.** Small and pure: the forms 2.0 already has, ported, with their CPU reference functions as the oracle. They need no data. They cover what the planned readers and protocols read.
- **PROJ in the runtime.** The `proj` crate is "bindings to the PROJ v9.9.x API" and "depends on libproj v9.9.x"; building libproj from source "requires CMake 3.22.1 or later", and its bundled build needs SQLite and libtiff (S6). A wasm32 build isn't stated (S6): can't tell. It would bring a C++ library and the EPSG dataset's terms into the runtime, against CS-1792's preference for reviewed crates, and its bytes would be large (2.0 already loads PROJ only on demand for that reason, `proj.ts:3-5`).
- **Rust Geodesy.** The `geodesy` crate 0.15.0 (MIT OR Apache-2.0, about 229 thousand downloads, crates.io API read 2026-12-04) is another pure-Rust candidate, described as "A platform for experiments with geodetic transformations and data flow". It calls itself experimental, so it likely fails CS-1792's battle-tested bar, and this note rules it out.
- **proj4rs.** "A pure Rust implementation of the PROJ.4 project", for "Rust and WASM", but "limited to CRS to CRS 2D transformations", with no WKT, and "The required/expected accuracy with PROJ 9.8 results is up to 1e-6 m" (S7, S8). 2D only would drop ellipsoidal heights.

### 7.4 Recommended

**The closed forms the readers and protocols need, in the math crate; other CRSs refused by name; general reprojection stays in 2.0's `@cesium/crs` for now** (decision 11.3, B). A source that needs a datum shift or a grid comes back as its own decision when one is planned.

## 8. Intersections and bounding volumes

### 8.1 Today

| | 2.0 | 1.x | Native |
| --- | --- | --- | --- |
| Tile volumes | `streaming/volumes.ts`: boxes, spheres and regions with "the exact geometry CesiumJS 1.x uses for tile selection", distance to the camera and plane classification (lines 1-7, _checked_), tested against 1.x within 10⁻⁹ × max(1, the scale's magnitude) (`test/volumes.test.ts:59-62`) | C/`BoundingSphere.js`, C/`OrientedBoundingBox.js`, C/`AxisAlignedBoundingBox.js`, C/`CullingVolume.js`; E/`Scene/TileBoundingRegion.js`, `TileBoundingS2Cell.js`, `TileOrientedBoundingBox.js`, `TileBoundingSphere.js`; E/`Core/S2Cell.js` | N/`CesiumGeometry/`: `BoundingSphere`, `OrientedBoundingBox`, `AxisAlignedBox`, `BoundingCylinderRegion`, `CullingVolume`; N/`CesiumGeospatial/`: `BoundingRegion`, `BoundingRegionWithLooseFittingHeights`, `S2CellBoundingVolume` over s2geometry 0.13.1 (N/`CesiumGeospatial/src/S2CellID.cpp:13-16`; N/`ThirdParty.json:99-101`) |
| S2 cells | None found (a search for `S2Cell` in `packages/`, _checked_) | Yes, with BigInt (E/`Core/S2Cell.js:160-161`) | Yes, through s2geometry |
| Ray tests | `Ellipsoid.rayIntersection` (`ellipsoid.ts:194`) | C/`IntersectionTests.js`: ray against plane, triangle, sphere, ellipsoid and box, and more (lines 27 to 968) | N/`CesiumGeometry/include/CesiumGeometry/IntersectionTests.h`: ray against plane, ellipsoid, triangle, box, oriented box and sphere (lines 32 to 226) |
| Horizon culling | `math/horizon.ts`, "as 1.x `EllipsoidalOccluder`" (lines 1-6) | C/`EllipsoidalOccluder.js` | No ellipsoidal occluder found (a search for `horizon` and `occlu` in its public headers). It has renderer-reported occlusion culling (`enableOcclusionCulling`, N/`Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetOptions.h:112-114`; `TileOcclusionRendererProxy.h`), and its source says fog culling stands in for horizon culling (N/`Cesium3DTilesSelection/src/Tileset.cpp:236-237`). CS-1649 should know of both |

### 8.2 Where they go

They are selection's math: distance to the camera for screen-space error, plane classification against the view, the horizon. Under the one-pipeline direction, selection is shared or it isn't, and its volumes go with it. **CS-1649 decides where selection runs; this note doesn't.** If CS-1649 moves selection into the runtime, the volumes move with it into the math crate, with 2.0's `volumes.ts` and its 1.x test as their oracle, and S2 cells come with them (2.0 has none today). If it doesn't, they stay in each viewer, and the runtime still needs a box or region per decoded tile, which its tiler computes (CS-1796).

Ray tests against the ellipsoid and triangles serve picks, which run in each viewer's own loop, so they stay each viewer's unless a runtime job needs one.

## 9. Other candidates the reading found

### 9.1 Tiling schemes, tile matrices and availability

All three have quadtrees over Web Mercator and geographic tiling (section 7.1); Native and 1.x also read implicit tiling's availability (N/`CesiumGeometry/include/CesiumGeometry/QuadtreeAvailability.h:16`, with Morton codes from libmorton, N/`Cesium3DTiles/src/ImplicitTilingUtilities.cpp:24`). They are already planned into the runtime by CS-1809 (tile matrix arithmetic, as plain-data jobs) and CS-1437 (the tile table). **No new decision:** they go with those items, in the runtime's math crate if decision 11.1 makes one.

### 9.2 Triangulation and densification

2.0's fills use `earcut` 3.0.2 behind one function, subdividing edges to a 100 m chord tolerance first (`packages/core/src/vector/fills.ts:6-40` for the subdivision, `DEFAULT_CHORD_TOLERANCE = 100` at line 48; `packages/core/package.json`, _checked_). 1.x's `PolygonPipeline` uses `earcut` too (C/`PolygonPipeline.js:1, 73-79`). Native uses earcut.hpp 2.2.4 in `CartographicPolygon` and in its GeoJSON converter (N/`CesiumGeospatial/src/CartographicPolygon.cpp:48-60`; N/`CesiumVectorData/src/GltfConverter.cpp:78-91`; N/`ThirdParty.json:33-35`). The transcoder triangulates in the runtime (CS-1755, section 6.3). **No new decision:** densification there uses the geodesics of section 5, in the runtime's math crate if decision 11.1 makes one.

### 9.3 Attribute decoding

Oct-encoded normals, quantization and zigzag deltas: 1.x's C/`AttributeCompression.js` (octDecode at 153, zigZagDeltaDecode at 364, dequantize at 420); Native's N/`CesiumUtility/include/CesiumUtility/AttributeCompression.h:28-68` and its quantized-mesh loader (N/`CesiumQuantizedMeshTerrain/src/QuantizedMeshLoader.cpp:142, 642`); 2.0's quantized-mesh decoder (`globe/quantizedMesh.ts`, _checked_). They are decoders' internals, so they go with the decoders (CS-1649 for tiles, CS-1790's first stage for terrain).

### 9.4 Geoid heights

Native samples EGM96's 15-minute grid bilinearly, from a buffer the caller supplies (N/`CesiumGeospatial/src/EarthGravitationalModel1996Grid.cpp:18-24, 56-81`). 2.0 reads geoid grids through PROJ (`@cesium/crs`). 1.x has none outside I3S (E/`Scene/I3SDataProvider.js:75`). No runtime job needs a geoid yet: KML's and CZML's heights are ellipsoidal or relative to the terrain. **Not now** (_design_); it comes back with the first source whose heights are orthometric.

### 9.5 Geometry generators

1.x has 31 generators (28 in C/, three in E/`Core/`), run in web workers (E/`Workers/createEllipseGeometry.js:1-9`). CZML's `ellipse`, `corridor`, `wall` and the rest need them, and CS-1755 already puts them with the styling runtime's generators (its section 5.2; `styling-runtime.md`, section 4.4). Their math is this crate's (ellipsoid, geodesics, local frames); the generators themselves are that plan's.

### 9.6 2.0's transform graph

2.0's transform graph compiles curvilinear maps (Web Mercator, transverse Mercator, height maps) into WGSL kernels with float64 emulation (`packages/core/src/transform/`, `df64Wgsl.ts`; `transforms/descriptor.ts:1-6`, _checked_). Its GPU half is shader code, which crosses to no other renderer (CS-1778, CS-1793), and only 2.0 draws with it. **It stays 2.0's.** Its CPU reference functions are the oracle for the runtime's closed forms (section 7.4), and the two are checked against one record so 2.0's GPU forms and the runtime's CPU forms describe the same map.

## 10. The costs this note couldn't measure

### 10.1 WebAssembly calls on hot paths

Can't tell. No Dyno run measures a synchronous call from TypeScript into the runtime's WebAssembly: `dyno runs` lists none for the runtime, and the one harness over it, `stylingRuntime`, measures "a first job's submit to its answer, then a job once loaded" on the content worker (`lab/pages.ts:224-228`, _checked_), a worker round trip rather than a call, with no recorded run found in `bench/results` or the results store. **No recommendation here depends on that cost:** every move recommended runs the math inside runtime jobs that already cross once per tile or batch. The one option that would depend on it (decision 11.1, B: 2.0's per-call math replaced by calls into the runtime) is gated on a Dyno measurement first (section 12, follow-up 5).

### 10.2 Size

Can't tell until built. The runtime's module size is measured by the same `stylingRuntime` harness (`runtimeBytesRaw`, `runtimeBytesGzip`, `bench/suite/instruments.mjs:135-139`, _checked_), so the math crate's bytes show up there when it lands, and each item that adds to it records the difference.

### 10.3 Calls through the C interface

A native host's calls run in-process today (CS-1792's answer: "CS-1781's C interface runs them in-process"). How a native host sandboxes the readers is open, and comes back to the owner from CS-1781's work (CS-1792's answer). Under decision 11.1 A the math runs inside the readers' jobs, so a sandbox on a native host would add a crossing to those calls; its cost: can't tell. The time of an in-process call: can't tell either. It needs a native measurement harness, which CS-1457's note proposes as part of a build spike (`docs/design/cesium-runtime-and-cesium-native.md`, section 10, item 2). That spike is Rust in Native's CMake, which CS-1779's answer leaves to the parallel project, so this tracker may never build the harness.

## 11. Decisions for the owner

Each is written so the main session can file it as it stands: kind `decision`, `decider: owner`, project CS-1648. Each was checked with `hitld rights who` and `hitld precedent match` on 2026-12-04: the decider is the owner, with no precedent candidates, on the basis each names. None asks anything of the Cesium Native team or the plugins: under CS-1778, what they take from the runtime is the parallel project's.

### 11.1 Does cesium-runtime hold one geospatial math crate of its own, and how do viewers' own math and it agree?

**Question.** CS-1777's answer asks whether math libraries are worth sharing across viewers. The runtime's jobs need ellipsoid conversions, local frames, geodesics and projections anyway (the decoded tile's float64 origin, the transcoder, the tiler, the protocol jobs). Should they live in one crate of the runtime, and should viewers call it, or keep their own math checked against it? Basis: blast radius and novelty (it sets what every viewer's math agrees with, and no precedent covers sharing beyond CS-1777's starting scope). Source: `docs/design/cesium-runtime-shared-math.md`, sections 3, 4, 6.1 and 10 (CS-1783).

**Options:**

- A. One math crate in the runtime (ellipsoids with 2.0's height correction, local frames, then geodesics and closed-form projections as 11.2 and 11.3 decide), with pxfm's module for transcendentals, used inside the runtime's jobs. Each viewer keeps its own per-call math; one vector record, written by the runtime, checks 2.0's TypeScript against it.
- B. A, and 2.0's per-call math (camera, picks, volumes) replaced by synchronous calls into the runtime's WebAssembly, after a Dyno measurement shows the crossing's cost.
- C. No shared crate: each job brings the math it needs.

**Recommended:** A. It gives every viewer the same results for whatever the runtime computes, with no new crossing, and catches drift between the runtime and 2.0 in tests. B can follow if the measurement is cheap; C writes the same math several times inside one workspace.

### 11.2 Which geodesic does the runtime compute?

**Question.** The transcoder needs geodesics and rhumb lines (CZML's `arcType`, densified edges). 1.x uses Vincenty's method, 2.0's measurements use Karney's through GeographicLib, and Native has none. Which does the runtime use, and from where? Basis: security (adding a crate widens trust, and is the owner's merge under CS-1792). Source: the same note, section 5.

**Options:**

- A. Karney's algorithm, through `geographiclib-rs` if CS-1792's review passes and its transcendentals can go through the math module, else a port; checked against GeographicLib's results.
- B. A port of 1.x's Vincenty method, so the runtime agrees with 1.x's.
- C. No geodesics in the runtime: densify along straight lines in longitude and latitude, as a first cut.

**Recommended:** A. It matches 2.0's measurements, and Karney's method is the one 2.0 already measures with. The disagreement with 1.x's Vincenty results is stated by a test, not hidden.

### 11.3 How much reprojection goes into the runtime?

**Question.** The readers refuse CRSs their formats don't define; 2.0 has PROJ in `@cesium/crs`; 1.x and Native have only geographic and spherical Web Mercator. What does the runtime carry? Basis: security and novelty (one option adds a C++ library and a dataset with its own terms; no precedent covers reprojection in the runtime). Source: the same note, section 7.

**Options:**

- A. None beyond what each format defines; refuse the rest by name.
- B. The closed forms the readers and protocols need (geographic and geocentric, Web Mercator, transverse Mercator and UTM, Lambert conformal conic), ported from 2.0's forms and checked against them; refuse the rest by name.
- C. PROJ in the runtime through the `proj` crate (libproj, a C++ dependency, SQLite, the EPSG dataset), after CS-1792's review.
- D. `proj4rs`, pure Rust, 2D only, no WKT, after CS-1792's review.

**Recommended:** B. It covers the planned sources, needs no data, and keeps a C++ library out of the runtime. A source that needs a datum shift or a grid comes back as its own decision.

### 11.4 Does the runtime convert CZML's inertial positions?

**Question.** CZML positions may be in an inertial reference frame. The time side channel's evaluator (CS-1804) gives values for every viewer; 2.0 and 1.x can convert inertial positions, Native can't. Does the runtime convert them, with Earth orientation and leap seconds, or hand them over as they are? Basis: public commitment (it sets what the time side channel's versioned payload format carries for every viewer). Source: the same note, section 6.2.

**Options:**

- A. Hand them over as they are, tagged inertial; each viewer converts with its own reference frame code.
- B. Convert in the runtime by IAU 2006/2000A, ported from 2.0's `@cesium/frames`, with the EOP and leap-second tables passed in by the host (the runtime does no I/O).
- C. Convert in the runtime by 1.x's IAU 2006 XYS tables.

**Recommended:** B. One conversion gives every viewer the same positions, which is CS-1788's point, and 2.0's `@cesium/frames` already states its accuracy and refuse past the EOP table's predictions.

## 12. Follow-ups

For the main session to file once the decisions are answered, each needing the decision named:

1. **work,** CS-1648: "cesium-runtime's math crate: ellipsoids, local frames and the math module, with a vector record that 2.0's TypeScript is checked against". Needs 11.1.
2. **work,** CS-1648: "Geodesics and rhumb lines in cesium-runtime's math crate, with CS-1792's review of any crate". Needs 11.2 and item 1.
3. **work,** CS-1648: "The closed-form projections in cesium-runtime's math crate, checked against 2.0's transform-graph forms". Needs 11.3 and item 1.
4. **work,** CS-1648: "Inertial positions in the time side channel: IAU 2006/2000A in cesium-runtime with host-supplied EOP and leap seconds". Needs 11.4 and CS-1804.
5. **work,** CS-1648 (only under 11.1 B): "Spike: the cost of a synchronous call from 2.0's TypeScript into cesium-runtime's WebAssembly, measured in Dyno". Needs 11.1.
6. **note for CS-1804** (only under 11.4 B): the time side channel's first cut evaluates Earth-fixed values only and refuses inertial ones by name until item 4 lands. CS-1804's done-when doesn't say so, and CZML satellite positions are often given in `INERTIAL`. The main session decides whether to add it.

## 13. Sources

- **S1.** Cesium Native, `main` at `7564c75` (2026-12-04): https://github.com/CesiumGS/cesium-native. Files cited in place as N/. Read 2026-12-04.
- **S2.** ECMA-262, the ECMAScript specification (Draft ECMA-262, November 24, 2026, ES2027): §4.2 "Hosts and Implementations", https://tc39.es/ecma262/multipage/overview.html; §21.3.2 "Function Properties of the Math Object", §21.3.2.8 `Math.atan2` (step 15) and §21.3.2.14 `Math.exp` (step 5), https://tc39.es/ecma262/multipage/numbers-and-dates.html. Read 2026-12-04.
- **S3.** crates.io, `geographiclib-rs`: https://crates.io/api/v1/crates/geographiclib-rs (description, `max_stable_version` 0.2.7, license MIT, downloads). Read 2026-12-04.
- **S4.** geographiclib-rs README, its introduction and "Benchmarking": https://github.com/georust/geographiclib-rs. Read 2026-12-04.
- **S5.** crates.io, `glam`: https://crates.io/api/v1/crates/glam (0.34.3, MIT OR Apache-2.0, its `f64` feature). Read 2026-12-04.
- **S6.** georust/proj README, "PROJ", "Requirements" and "Feature Flags": https://github.com/georust/proj; crates.io, `proj` 0.32.0: https://crates.io/api/v1/crates/proj. Read 2026-12-04.
- **S7.** proj4rs README, its introduction, "JavaScript API", "Features and Limitations", "WKT support" and "Grid supports": https://github.com/3liz/proj4rs. Read 2026-12-04.
- **S8.** crates.io, `proj4rs` 0.3.1: https://crates.io/api/v1/crates/proj4rs. Read 2026-12-04.

## 14. Not decided here

The owner's scope fence. This note proposes; it settles none of these:

- **The four decisions** of section 11.
- **The C interface's form** (CS-1779, CS-1781), and whether math is offered through it as job types of its own. This note recommends math inside jobs only; what the interface exports is CS-1781's.
- **Anything CS-1649 (tile selection) decides,** including where bounding volumes, culling and the horizon run (section 8).
- **Anything CS-1755 decides** (outside sources), including which readers exist and what they refuse.
- **How Cesium Native and the plugins change** (CS-1778's parallel project): the note says what the runtime would offer and asks nothing of those teams.
- **The crate review itself** (CS-1792): naming a candidate crate here doesn't approve it.
- **The handbook:** no change.
