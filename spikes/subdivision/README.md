# Subdivision spike (CS-577)

A decision tool for CS-300's open question in [breps-and-geometry-queries.md](../../docs/design/breps-and-geometry-queries.md), "Subdivision surfaces": convert Catmull-Clark cages to the GPU's Bézier patches with **OpenSubdiv's Far compiled to WebAssembly**, or with **a conversion written in TypeScript**. Both routes run on the same cages, and the Lab page measures conversion time, patches, memory, accuracy against a reference limit surface, the GPU's draw cost and download size. The decision item that comes out of it is the owner's; the spike's own recommendation is in the item.

Nothing downloaded or built from OpenSubdiv is in the repository: `osd/build.sh` builds outside it, and the dev server serves that build only when `OPENSUBDIV_WASM_DIR` names it.

## Run it

```sh
# OpenSubdiv 3.8.0 (tag v3_8_0 from PixarAnimationStudios/OpenSubdiv), checked out outside the repository:
git clone --depth 1 --branch v3_8_0 https://github.com/PixarAnimationStudios/OpenSubdiv.git ~/.cache/cesium-spikes/opensubdiv/src-3.8.0
# Its tag object should be 1631f65b5804a38004d49df8a40a7762a996ef59 and its commit 1d90921ea32b9dcae31d30b907cbacefc0c616bf.
# OpenSubdiv publishes no release assets, checksums or signatures (the tag is unsigned), so the check is those git object IDs.
# The SHA-256 of `git archive --format=tar.gz --prefix=OpenSubdiv-3_8_0/ HEAD` at that commit, as made for this spike, is
# 478592c30bd582396b20cd665e49e37648836b5fe9dd66e7de6c2564a1335741 (that archive is a local check only).
# Its license is the Tomorrow Open Source Technology License 1.0: Apache 2.0 with a different trademark section (its LICENSE.txt).
EMSDK=<an installed Emscripten SDK> sh spikes/subdivision/osd/build.sh   # → ~/.cache/cesium-spikes/opensubdiv/wasm/{o3,oz}

# The Lab page, through Dyno (its run id lands in the results store):
OPENSUBDIV_WASM_DIR=~/.cache/cesium-spikes/opensubdiv/wasm npx @cesium/dyno lab subdivision --port <your port>
# Download sizes (deterministic, no timing):
node spikes/subdivision/size.mjs
# Memory, the same way for both routes (Node, no GPU; run it behind the machine's quiet gate):
node spikes/subdivision/memory.mjs
# The TypeScript route's tests; with OPENSUBDIV_WASM_DIR set, also against OpenSubdiv's patches:
OPENSUBDIV_WASM_DIR=~/.cache/cesium-spikes/opensubdiv/wasm/o3 npx vitest run test/subdivisionSpike.test.ts
```

Opened by hand, `/spikes/subdivision.html` has a Run button. Without the OpenSubdiv build it measures the TypeScript route alone and says so.

## Files

| File                | What                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catmark.ts`        | The TypeScript route: feature-adaptive Catmull-Clark to bicubic Bézier patches. Regular faces convert exactly (boundaries by phantom points, USD's `edgeAndCorner`); faces at extraordinary vertices are refined with their neighbors to the isolation level, then take an end cap (exact limit corners, Loop and Schaefer's tangents and interior points). Smooth quads with boundaries only. |
| `osd/bindings.cpp`  | The OpenSubdiv route: Far's adaptive refinement and patch table with B-spline end caps, each patch's Bézier net by interpolation at 4 × 4 parameters; and the reference, Gregory end caps evaluated at (face, u, v).                                                                                                                                                                           |
| `osd/build.sh`      | Builds Far (with Sdc and Vtr) and the bindings with em++ at `-O3` (speed) and `-Oz` (size), outside the repository.                                                                                                                                                                                                                                                                            |
| `opensubdiv.ts`     | Loads the build and converts in a fresh instance, reading times, memory and patches back.                                                                                                                                                                                                                                                                                                      |
| `models.ts`         | The cages, made here: a cube, a regular torus, an open sheet, boxes of 8 × 8 and 64 × 64 per side, and geodesic spheres split into quads (valences 3, 5 and 6).                                                                                                                                                                                                                                |
| `patches.ts`        | What both routes share: evaluation at (face, u, v), the samples, the exact limit positions at the cage's vertices, and the b-rep form the GPU draws (one untrimmed face per patch).                                                                                                                                                                                                            |
| `memory.mjs`        | Peak resident set of each route's conversion, each in a fresh Node process, less a baseline process that builds the cage and loads the module (`memoryChild.ts` is the process).                                                                                                                                                                                                               |
| `size.mjs`          | Download sizes: the TypeScript route bundled and minified, OpenSubdiv's builds, raw, gzip and brotli.                                                                                                                                                                                                                                                                                          |
| `../subdivision.ts` | The Lab page (`dyno lab subdivision`).                                                                                                                                                                                                                                                                                                                                                         |

## What it found (Dyno run 2026-11-24T12-15-15-415Z-apple-metal-3)

One run of `dyno lab subdivision` on an Apple M2, with the machine under load from other work, so times are indicative and compared within the run; the run's file in the results store has every row. Memory comes from `memory.mjs` instead, below.

- **The same patches.** At isolation levels 1 to 6, on every cage, both routes make the same number of patches, and on faces without an end cap the same surface (within 10⁻¹² m; `test/subdivisionSpike.test.ts` checks it against OpenSubdiv's build). At the cage's vertices both are at the exact limit positions (within 10⁻¹⁵ m).
- **End caps.** Near extraordinary vertices, the TypeScript caps are 10 to 12 % farther from the reference than OpenSubdiv's B-spline caps at the same level, and their normals 1.6 to 1.8 times as far off; both converge at the same rate, about 2.4 times per level at the cube's valence 3 and 1.7 times on the geodesic sphere (valences 3, 5 and 6): on the geodesic sphere of frequency 4, 1.15 mm at level 4 against 1.03 mm, on a sphere of radius 1 m. The reference's own spread there is 0.11 mm, so differences of that size are real but their ordering at the smallest levels isn't a measurement of the limit surface.
- **Time.** On regular or mostly regular cages the two are within a factor of about 1.5 of each other (the 64 × 64 box: about 60 ms against 50 ms). Where most faces touch an extraordinary vertex, OpenSubdiv is 2.5 to 4.5 times faster (the geodesic sphere of frequency 16, 15,360 faces, at level 4: about 3.1 s against 0.7 s), and half of its time is the bindings' own Bézier step, which a direct basis change would shorten. The TypeScript route isn't optimized (a map per level for adjacency).
- **Memory.** About half for the TypeScript route on cages up to 25,000 patches, and about equal on the largest (below); not a reason to choose either. The Lab page's memory columns count different things for the two routes (typed arrays alive for TypeScript, which leaves out its adjacency maps and number arrays; malloc's footprint for OpenSubdiv) and aren't compared; an earlier reading of them put the TypeScript route well below OpenSubdiv, and that was wrong.
- **Download.** The TypeScript route is 3.3 KB gzipped (7.6 KB minified); OpenSubdiv's Far is 74.8 KB of WebAssembly gzipped at `-Oz` plus a 2.7 KB loader (97 KB at `-O3`): about 23 times as much.
- **Drawing.** The GPU's cost follows the cells it dices, and the two routes' patches cost about the same. What doesn't scale is the b-rep form: one face per patch makes `addBrep` take minutes for 150,000 patches, and at 338,000 patches the span records (151 MB) exceed a world's 128 MiB arena. Subdivision needs a patch path of its own, whichever route converts.

## Memory, measured the same way

`memory.mjs` runs each conversion in a fresh Node 24.19 process (no GPU, no browser): the cage is built, for OpenSubdiv the `-O3` module is loaded and instantiated, then the route converts it. The figure is the process's peak resident set (`ru_maxrss`) less the same process without the conversion, the median of 3 pairs. It counts everything the route and its JavaScript glue hold, the JavaScript heap included (garbage not yet collected too), the WebAssembly memory (which only grows) and OpenSubdiv's copy of its output into JavaScript arrays. Run twice, on an Apple M2 with 8 cores whose one-minute load average was 156 falling to 113 for the first run and 94 to 64 for the second, so times from these runs aren't used. Peak resident set above the baseline, MiB, both runs:

| cage (patches)        | level | TypeScript  | OpenSubdiv  |
| --------------------- | ----- | ----------- | ----------- |
| box 64 × 64 (24,720)  | 2     | 26 and 33   | 78 and 77   |
| box 64 × 64 (24,864)  | 4     | 34 and 35   | 77 and 75   |
| geodesic 4 (9,600)    | 2     | 32 and 33   | 69 and 69   |
| geodesic 4 (21,120)   | 4     | 61 and 60   | 98 and 97   |
| geodesic 16 (153,600) | 2     | 298 and 349 | 293 and 292 |
| geodesic 16 (337,920) | 4     | 672 and 669 | 720 and 721 |

On the largest cage the TypeScript route is about 7 % lower, and the two runs of the 153,600-patch case differ by more than that between the routes, since garbage collection decides when the JavaScript heap is released. The two routes' baselines are within 3 MiB of each other for each cage (49 to 72 MiB), and the subtraction leaves the allocator's own slack in. For scale, the WebAssembly memory OpenSubdiv grew to (16 to 547 MiB) and the typed arrays the TypeScript route held at once (10 to 342 MiB) are in the same output; neither alone is the route's cost, which is what the resident set adds up.

## What the comparison can and can't say

- **Accuracy** is against OpenSubdiv's Gregory end caps at isolation level 10, at the same (face, u, v): an upper bound on the distance between the surfaces. That reference isn't the limit surface either; its spread against its own level-8 build is printed beside it, and a distance below the spread can't be told from zero. At the cage's vertices the limit position is known exactly, so that column is against the closed form.
- **Coverage** differs, and the numbers don't show it: OpenSubdiv handles creases and corners with sharpness, holes, triangles and n-gons, non-manifold input and face-varying data (UVs across seams). The TypeScript route covers smooth quads with boundaries and sharp corners; each of the others is more code.
- **The GPU** draws each patch as its own untrimmed face. Neighboring patches at different depths can leave cracks, which neither route fixes here; that is CS-312's work either way.
- **Time** is the main thread on one machine, through Dyno (run ids in the CS-577 report). OpenSubdiv's time doesn't include instantiating the module; its compile time is separate.

## What the tests don't cover

- **The cap on a boundary** (the flat branch in `capNet`): no model has a boundary vertex with three or more faces, so it never runs, and the TypeScript route isn't checked there.
- **Cap geometry beyond the exact corners, watertightness and convergence with level.** The edge points (the tangent rule) are covered only through watertightness and the tangent scale's table; the interior points only through the cube's closed form at level 0; convergence only as "two levels at least halve the distance to a level-8 build". How close a cap is to the limit surface is measured in the Lab accuracy table, not tested. Each test fails under at least one mutation of `catmark.ts`, and the interior-point rule under three.
- **What `catmark.ts` doesn't support:** triangles and n-gons, creases and semi-sharp edges, holes, non-manifold input, face-varying data. It reads its input as quads and doesn't check that they are.
