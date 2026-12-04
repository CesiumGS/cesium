# B-rep tile storage, and USD's B-reps without OpenUSD (CS-576, 2026-11-30)

**What this holds:** CS-576's spike for two of the open questions in [breps-and-geometry-queries.md](breps-and-geometry-queries.md): whether b-rep tiles store free-form surfaces and curves as **pre-split rational Bézier patches** (what the draft extension `BENTLEY_brep` stores today) or as **NURBS split on the client**, and a way to **read USD's B-reps without building OpenUSD** for WebAssembly. It is a decision tool: it states the data, the settings, the costs and the A/B comparison, and it ends in two questions for the owner. CS-304's approach follows the answers. The code is in [spikes/brep-storage/](../../spikes/brep-storage/README.md); nothing in `packages/` changed, and there is no engine path or build branch.

**What to read first:** "The decisions", then "Bytes per tile" and "The USD path". Times are pending: the Dyno run that measures decoding, splitting and the GPU runs in the quiet window (below), and its verdicts go in "Times" when its run ID is in.

## The decisions

### 1. How tiles store free-form geometry

**Question:** in `BENTLEY_brep`, does a b-rep's free-form geometry (surfaces, 3D edge curves and pcurves) travel as the rational Bézier patches and segments the GPU draws, or as the NURBS they come from, split as the tile loads?

- **A. Pre-split Bézier patches** (today's draft). The client copies arrays and is done. Every NURBS span becomes a patch of 4 doubles per control point; a bicubic surface of n × m spans goes from (n + 3)(m + 3) control points to 16·n·m.
- **B. NURBS, split on the client** (_recommended, provisionally_). Degrees, counts, knots, x, y, z per control point, and weights only when rational. The client splits them on load into exactly the patches A stores (array for array, checked) and charges the split's output to the content budget before allocating it, since a few knots can stand for many patches.
- **C. Either, chosen per surface and curve by the tiler:** never larger than A, at the cost of two paths in every reader. The spike's reader already reads both per entry, so this is B plus a writer's rule.

**Recommendation: B**, if the night run's decode times stay below the transfer time of the bytes they save (below). On the four NIST parts, NURBS tiles are 44 to 48 % smaller with Brotli for the two with B-spline surfaces, 20 % smaller for a third, and 5 % larger for the smallest; on SMLib's all-NURBS solids, 3 to 26 % smaller. The GPU draws the same patches either way. The reader grows by about 3.6 KiB with Brotli (5.6 KiB against 2.0 KiB, with both splits in it). If the run shows the split costs more than the bytes it saves, A.

### 2. How `BrepSource.fromUsd` reads USD's B-reps (CS-304, and CS-559's USD source)

**Question:** read usd-brep's `BrepArray` schema in the browser with the TypeScript subset reader CS-901 chose and an adapter of our own, or with OpenUSD?

- **A. The subset reader and a TypeScript `BrepArray` adapter** (_recommended_). No new dependency, no WebAssembly, no threads. 21.1 KiB with Brotli for the whole path (the subset reader 11.5 KiB, the engine parts it calls 3.5 KiB, the adapter about 6 KiB). Reads UV trim curves when the file has them; when it doesn't, it projects each edge onto its faces, with two known failures (below).
- **B. OpenUSD in WebAssembly** with usd-brep's own reader (`BREP_USD_DATA`) built against it: CS-900 measured OpenUSD alone at 1.7 MB with Brotli, 138 to 153 ms to start, and a cross-origin isolated host page (threads). usd-brep's reader and its SMLib bridge would add to that, and nobody has built them for WebAssembly.
- **C. Offline only:** usd-brep's native tools (OpenUSD and SMLib) convert USD to tiles on a server or in the tiler, and the browser never reads USD's B-reps. This complements A for tiling; it doesn't serve `fromUsd`.

**Recommendation: A** for the browser, with C for the tiler where a host has native tools; and ask usd-brep's writers for UV trim curves (`BrepCurveUvNurbAPI`) on content we tile, since with them the read is a copy and without them it is a projection.

## The data

- **NIST's MBE PMI test models** (FTC-11, FTC-06, FTC-10, CTC-05; geometry-only AP203), from setup's store, through Open CASCADE (CS-310: not shipped; examples load it from the store). Why: real trimmed CAD parts, the item names them, and STEP is how most CAD reaches a tiler. Most faces are analytic; FTC-10 has one B-spline face (18 patches) and CTC-05 nine (27 patches), and OCCT writes 1,127 to 1,551 of their edges' and pcurves' curves as B-splines (36 for FTC-11).
- **Three SMLib solids** built in the spike (a plate with six holes, a flange, a block with a dome and a hole; 8 to 12 faces). Why: SMLib holds every surface as a NURBS, analytic ones included, as usd-brep's `BrepArray` does, so these stand for a tiler fed from USD's B-reps.
- **usd-brep's own `BrepArray` samples** (NVIDIA-Omniverse/usd-brep at commit `3fd5b954…`, the one setup pins for SMLib; Apache 2.0): 23 sample files and the 107 deliberately broken files of its validator, fetched into the store (the spike's README says how), never committed. Why: the only real files in the schema; they are small (a cube, a cone, a mouse of 4 faces).

## The settings

- **Bézier storage:** `BENTLEY_brep` as `packages/core/src/brep/gltf.ts` writes it, read by `readBrepExtension`. **NURBS storage:** the same extension with NURBS-made entries replaced by their NURBS (`spikes/brep-storage/tile.ts`); everything else (analytic surfaces, topology, tolerances, IDs, straight edges) the same.
- **Splits:** the engine's (`nurbsSurfaceToPatches`, knot by knot) and a direct one (The NURBS Book's A5.6, `decompose.ts`), which agrees with it to rounding (within 10⁻¹³ relative in the tests), so B isn't judged by the slower of two exact methods.
- **Bytes:** one tile per model, the extension's JSON and binary chunk without the fallback mesh (the same in both); gzip at level 9 and Brotli at quality 11 in Node (`report.mjs`). The Lab page repeats raw and gzip in the browser.
- **Times** (the Lab page, `dyno lab brepStorage`): the main thread, 21 samples after 3 warm-up runs, each sample the mean of back-to-back runs lasting 5 ms or more (the page's clock reads in 0.1 ms steps); the GPU at a 0.5 px error target, 1024 × 768, after 60 ticks, from `engine.stats.gpuMs` and its passes.

## Bytes per tile

Deterministic (`node spikes/brep-storage/report.mjs`); every NURBS tile decodes to the same form as the Bézier tile, array for array.

| Model (set)    | Faces | NURBS surfaces → patches | NURBS curves → segments | Raw, NURBS / Bézier | gzip  | Brotli: Bézier → NURBS  |
| -------------- | ----- | ------------------------ | ----------------------- | ------------------- | ----- | ----------------------- |
| FTC-11 (STEP)  | 6     | 0 → 0                    | 36 → 58                 | 112 %               | 102 % | 2.1 → 2.2 KiB (105 %)   |
| FTC-06 (STEP)  | 144   | 0 → 0                    | 1,127 → 1,705           | 101 %               | 76 %  | 27.2 → 21.8 KiB (80 %)  |
| FTC-10 (STEP)  | 214   | 1 → 18                   | 1,493 → 4,470           | 63 %                | 52 %  | 78.3 → 43.8 KiB (56 %)  |
| CTC-05 (STEP)  | 208   | 9 → 27                   | 1,551 → 4,171           | 67 %                | 50 %  | 103.3 → 53.9 KiB (52 %) |
| Plate (SMLib)  | 12    | 12 → 30                  | 90 → 162                | 102 %               | 74 %  | 2.9 → 2.1 KiB (74 %)    |
| Flange (SMLib) | 10    | 10 → 31                  | 63 → 147                | 99 %                | 75 %  | 3.1 → 2.3 KiB (75 %)    |
| Dome (SMLib)   | 8     | 8 → 18                   | 60 → 142                | 93 %                | 93 %  | 5.6 → 5.4 KiB (97 %)    |
| usd-brep mouse | 4     | 4 → 44                   | 18 → 407                | 56 %                | 80 %  | 28.1 → 23.1 KiB (82 %)  |

What the table says:

- **The saving comes from curves as much as surfaces.** On the STEP parts, OCCT's edges and pcurves are B-splines of several spans; split, each span is a segment with its own copy of the shared end points and a weight per point. FTC-06 has no B-spline surface and still compresses 20 % smaller.
- **Where everything is one span, NURBS costs a little more:** knots for a span that Bézier storage doesn't need (FTC-11, and the raw size of the SMLib solids). Compression hides most of it.
- **NURBS compresses better:** the split's points are blends of the NURBS points, so the Bézier tile's bytes repeat less.
- The mouse's pcurves are the adapter's projections (the file has none), so its row says more about the USD path than about storage.

## Times

Pending: the Lab run (`dyno lab brepStorage`, through `dyno measure start`) is queued for the night runner, and its run ID and verdicts go here. It measures, per model: decoding the Bézier tile, decoding the NURBS tile with each split, the GPU's time for both decoded forms, and the USD path's compose and build times. A smoke run of the page before the measurement (a probe; no number from it is used) passed with every decode identical to the source form.

**How to read the result for decision 1:** B is worth its split where the extra decode time is less than the transfer time of the bytes it saves. At 10 Mbit/s a KiB takes about 0.8 ms, so for CTC-05 (about 49 KiB saved with Brotli) the split may take up to about 40 ms before A wins on load time; on a fast link the margin shrinks, and memory and the GPU are the same either way.

## The USD path

**What was tried:** usd-brep's `BrepArray` schema, read with the TypeScript subset reader (`spikes/usd-subset/`, CS-901's choice) and an adapter of our own (`spikes/brep-storage/usdBrep.ts`). The schema is plain uniform arrays (regions, shells, faceuses, faces, loops, edgeuses, edges, vertices, and the geometry of each kind packed by occurrence), so the subset reader composes it as it is, and reading it is a walk over the arrays. The schema's analytic surfaces use the form's parameterizations; NURBS surfaces are transposed from the schema's U-rows to the form's u-fastest order; units follow the stage's `metersPerUnit` (USD's default of 0.01 m when unset, as in all of usd-brep's samples).

**Its size:** 21.1 KiB with Brotli for the subset reader, the adapter and the engine parts the adapter calls (65.6 KiB minified). No new dependency; nothing to build.

**Its build:** none. TypeScript, bundled with the engine.

**What it read:**

- **usd-brep's samples:** all 14 b-reps in the 13 sample files with geometry (cubes, a cube with a void, a cone, the mouse, two shifted periodic cylinders, two cubes in one prim) read and validate clean, except the non-manifold cubes, whose four validation problems are their non-manifold edges. The cone's apex becomes a pole, as SMLib's own export makes one. The mouse's edges lie up to 0.02 mm off its surfaces (the file's own gap, 100 times its stated tolerance); the adapter reports that apart from its pcurves' own error (0.2 µm) and widens the edges' tolerances to cover both.
- **Refused, with reasons:** the samples that are empty or deliberately defective, a cylinder with a vertex loop, and a full-period cylinder whose loop doesn't repeat its seam edge (the last two are usd-brep's own "coverage limits"). Of the validator's 107 broken files, the adapter refuses 66 and reads 41: it checks counts, indices and the geometry it uses, not the validator's rules on extents, radial chains or faceuse pairing.
- **SMLib's solids written as `BrepArray`** (`usdWrite.ts`) read back valid, with the same faces and edges, both with UV trim curves (copied) and without (projected), except the Dome without UV curves, where a sphere's seam meridian runs into its pole and the projection fails; the adapter refuses that b-rep and says why.

**Its limits:** without UV trim curves the adapter projects, which is the costly half of a read and fails on the two cases above; vertex loops, wire edges and point shells aren't read; the prim's transform and materials aren't read; no crate-format `BrepArray` was available to test; the projection's work isn't charged to a budget yet.

**What not building OpenUSD gives up:**

- **Full composition.** The subset reader refuses or leaves out relocates, value clips, time offsets, variant fallbacks and deep inherits (CS-833's list). A `BrepArray` is plain uniform arrays, so this matters only for assets built with those arcs around their b-reps.
- **usd-brep's own reader, validator and tessellation** (`BREP_USD_DATA`, the `brep_validator` rules, `HYDRA_USD_BREP`), and the schema's registration in OpenUSD (the schema is codeless, so there would be no generated classes either way). The adapter reimplements the reading; the validator's rules it doesn't check are listed above.
- **SMLib's bridge from USD** (`BREP_SM_USD`), which links OpenUSD: healing on import, and the kernel's own UV trim curves for files without them. Without it, the adapter projects, and a host that needs healing would hand the form to SMLib through its API (not tried here).
- **An exact match with OpenUSD on composition**, which CS-914's oracle test checks for the subset reader on SimReady samples; `BrepArray` files aren't in that oracle's fixtures yet.

## Not decided here

- CS-304's b-rep tiles themselves, which follow the owner's answers.
- B-rep trims (CS-309), edges and sections (CS-1336), WebGL 2 b-reps (CS-1633).
- Open CASCADE's place: settled by CS-310, not shipped.
- The extension's name: it stays the draft `BENTLEY_brep`.
- Evaluating NURBS directly on the GPU (no split at all): not measured; it would change the GPU's cost and its kernels.

## Checked

2026-11-30, on the spike's code at its commit on `hitld/CS-576-brep-storage-spike`; the bytes and the USD results from `node spikes/brep-storage/report.mjs`.
