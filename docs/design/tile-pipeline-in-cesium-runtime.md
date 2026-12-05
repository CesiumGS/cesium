# Tile selection and content decoding in cesium-runtime: what moves, the seam, threads and memory, and what stays in TypeScript (design note, 2026-12-05)

**What this holds:** The design CS-1649 asks for, and CS-1651's c1. Under the owner's "one pipeline" answer (2026-12-05), it places each part of 2.0's tile selection (traversal, screen-space error, prediction, the request queue, the cache and the budget) and of content decoding (tileset JSON, glTF and 3D Tiles payloads, Draco, Basis, meshopt) either in cesium-runtime or in the engine's TypeScript, with a reason (sections 4 and 5). It defines the seam between them in the content-source seam's terms: what crosses, as which buffers, on which thread, and who owns memory and cancellation (section 6). It designs selection as a policy interface, with `Budgeted` complete, `Stepwise` for parity and room for others, and the Dyno comparison between them (section 7). It states the costs that decide it, measured, cited or "can't tell" (section 8), and what Cesium Native would share, offered and not asked (section 9). Each choice is given as options with a recommendation, and the owner's decisions are written out in section 10. **The note settles none of them, and nothing here is built.**

**Read first:** "At a glance" (section 1), "What moves, piece by piece" (section 4), "The seam" (section 6), the decisions (section 10) and "Not decided here" (section 13).

**What it read.** This branch at `c236ec264f` (main as dispatched, 2026-12-05) for the repository's code, design notes and items. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Outside facts cite a source in section 12 by its number (S1, S2…), with its URL and the date it was read. Dyno runs are cited by run ID, and their values stay in the results store: this note gives ratios and words only. "Can't tell" means neither a run nor a source says. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Exists_: built on this commit, _checked_.
- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 10.

**Its inputs:**

- CS-1649's done-when and its three notes of 2026-12-05: "one pipeline", "what the design starts from" and "selection algorithms".
- The owner's answers on cesium-runtime and Cesium Native: CS-1777 (B, a thin Native shell over the runtime, or the runtime in its place in the plugins; the starting scope is "styling (vectors and other datatypes too), tile decoding, tile selection, and client-side tile transcoding"), CS-1778 (no shader code through the runtime to any renderer, 1.x included; generated WGSL kernels for 2.0 stay allowed; Native's and the plugins' changes are a parallel project) and CS-1779 (a C interface over the same job types and plain-data payloads as the WebAssembly module, a cbindgen header checked in CI; the interface, the payload formats and the styling languages each carry their own version; exact pins until 1.0).
- The owner's answers on CS-1755's design (`docs/design/outside-sources-in-cesium-runtime.md`): CS-1787 (D, the decoded tile: "a glTF-shaped decoded tile in buffers with a float64 origin per tile and optional float64 source columns; files only for export, serving and the validator"), CS-1788 (every time-bound value in the runtime's side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (CesiumJS 1.x is the second viewer, after CS-1439) and CS-1792 (battle-tested crates, each reviewed for security before it's taken; readers run sandboxed).
- CS-1793 (planned): renderer-agnostic output and viewer kernel hooks. This note designs no kernel and no hook.
- `docs/design/cesium-runtime-and-cesium-native.md` (CS-1457): the host owns threads, memory and I/O (its sections 4.3 and 4.4); inputs are borrowed for a call, outputs are the runtime's until released, and no panic crosses the boundary (its section 5.2).
- `docs/design/content-source-seam.md` (CS-552, CS-847): `SourceKind`, `ContentSource`, the selection kinds, the budget's wants and grants, the tile-tree kit, decoders as job types, sinks.
- `docs/design/tile-selection-and-memory.md` (the `Budgeted` policy's design, built and not built), `docs/design/job-system.md` (the worker pool, cancellation, shared memory detected and never required), `docs/design/scene-model.md` (one tileset across worlds, CS-1554 A, and the decode cache, CS-1558), `docs/design/parity.md` (L1 and L1′).
- CS-1437 (a tileset's JSON parsed and flattened in the runtime into a versioned tile table), CS-1662 (the tile-tree kit in the runtime), CS-811 (2.0 owns its Basis and Draco decoders), CS-1795 (the decoded tile and the source framework), CS-1794 (the spike that measures decoded tiles read in place), CS-1558 (the decode cache), CS-970 (feature IDs from content checked), CS-98 and CS-464 (selection off the main thread in TypeScript), CS-318, CS-320, CS-321, CS-322, CS-572, CS-672 and CS-1741.

## 1. At a glance

```text
 engine (2.0's TypeScript, main thread or the engine's thread in worker mode)          cesium-runtime (Rust)
 ---------------------------------------------------------------------------           ---------------------------------------
  views (cameras, frusta, pixel sizes, weights, motion), interest regions,   ---tick inputs--->   the pipeline session (one per engine)
  the byte grant, occlusion and GPU-byte feedback, acks of uploads/evictions                       tile table: every tree, every source
                                                                                                   per-tile state, policies (Budgeted,
  draw lists per view, transitions, mixed-LOD clip boxes,                <---tick outputs----     Stepwise, others), prediction, the
  ordered requests, cancels, evictions, stats                                                      tile-level budget, request order
        |                                                                                                    ^
        v                                                                                                    | index updates
  request path (host.fetch, per-origin window) --bytes--> worker pool: decode jobs ------------------------+
                                                           (tileset JSON, subtrees, glb, b3dm, i3dm, cmpt, pnts,
                                                            Draco, meshopt, KTX2/Basis; transcoded sources)
                                                                 |
                                                                 v decoded tiles (glTF-shaped buffers, float64 origin)
  apply phase: decode cache (CS-1558), upload, draws; geomorphs, curvilinear warps, LOD fades, occlusion test
```

| Choice | Recommendation | Status | Where |
| --- | --- | --- | --- |
| One pipeline for every source | 3D Tiles, terrain and transcoded sources share the tile table, selection, budget, request order and decoded tiles | Decided (the owner, 2026-12-05) | 2 |
| What moves into the runtime | The tile table, traversal and screen-space error, every policy, prediction, the tile-level budget, eviction choice, request order, and every payload decode | Design | 4, 5 |
| What stays in the engine | Drawing and the view-dependent stages (geomorphs, curvilinear warps, LOD fades, mixed-LOD clipping), the occlusion test on the GPU, uploads and GPU memory, the per-origin request window, image decoding, and queries over what is resident | Design | 4, 5 |
| Where the pipeline's state lives | A session: a stateful handle, in a dedicated worker in browsers, called in place by native hosts; it amends CS-1779's answer and CS-1457's section 4.3 | Open | 6.2, 10.1 |
| The engine-wide byte budget | The engine's arbiter stays the one ledger; the runtime is one client that orders tiles inside its grant | Open | 4.4, 10.2 |
| The per-origin request window | Stays the host's; the runtime orders requests | Open | 4.5, 10.3 |
| PNG, JPEG and WebP | Decoded by each viewer's platform decoder; the decoded tile carries the bytes | Open | 5.4, 10.4 |
| Selection as a policy interface | `Budgeted` complete, `Stepwise` for parity, room for others; chosen and configured per tileset or source through the runtime | Decided (the owner's note, 2026-12-05); its shape is Design | 7 |
| Non-view clients (physics, rays, heights) | Interest regions with an error in meters, beside views, through the same selection | Open | 4.3, 10.5 |
| The order of the move | `Stepwise` first, against L1 parity; then `Budgeted`; the TypeScript path gives way per policy once Dyno shows no regression | Open | 11, 10.6 |
| CS-98, CS-464, CS-97 and CS-449 | Overtaken or merged, as section 10.7 lists | Open | 10.7 |
| What Cesium Native would share | The same session through the C interface; offered, not asked | Decided as a parallel project (CS-1778) | 9 |

## 2. The one pipeline, as the owner set it

_Decided._ These hold for everything below.

- **One decoded-tile interface for every viewer** (CS-1787 D): a glTF-shaped decoded tile in buffers, a float64 origin per tile, optional float64 source columns. A glb decodes into the same structure as a transcoded MVT tile. Files are written only for the validator in 2.0's tests (CS-1788).
- **One pipeline** (the note on CS-1649 and CS-1651, 2026-12-05): 3D Tiles and every transcoded source (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. "A viewer has one interface: select tiles, receive decoded tiles."
- **Drawing and the view-dependent pieces stay with each renderer** (the same note): geomorphs and curved-map warps are named, and this note says which others (section 4).
- **Time in the side channel** (CS-1788): every time-bound value, availability included, is evaluated at the scene time. Selection sees availability only as the side channel's answer at the tick's scene time (section 4.1).
- **No shader code through the runtime to any renderer** (CS-1778); generated WGSL kernels for 2.0 stay allowed until CS-1793 decides. Nothing in this design generates a kernel.
- **Battle-tested crates, each reviewed for security before it's taken; readers sandboxed** (CS-1792). In the browser the sandbox is the runtime's WebAssembly in a worker, inside the trust boundary's limits.
- **Measured in Dyno against today's TypeScript path before anything gives way** (the one-pipeline note, CS-1790's answer).
- **The host owns threads, memory and I/O** (CS-1457's note, sections 4.3 and 4.4): the runtime starts no thread and does no I/O. Those sections and CS-1779's answer also make every call a job: a stateless call over plain-data payloads. A stateful session doesn't fit that rule, so decision 10.1's A would amend CS-1779's answer and CS-1457's section 4.3 (section 10.1 says how).
- **Selection moves into the runtime as a policy interface** (the selection-algorithms note, 2026-12-05): `Budgeted` complete, `Stepwise` for parity, room for others, selectable and configurable per tileset or source, compared in Dyno on the same scenes.

## 3. 2.0's selection and decoding today

All _checked_ on `c236ec264f`. Paths are under `packages/core/src/`. Line numbers are as of that commit.

### 3.1 Selection

- **The tree is an object graph.** `Tile` (`streaming/Tile.ts`) is a class with `parent` and `children` pointers, per-view state as one `TileViewState` object per view (`viewState()`), an intrusive least-recently-touched list (`touchPrev`, `touchNext`), sets and maps for holes and items, and bit masks per view. No struct-of-arrays table exists; it is designed (`docs/design/tile-selection-and-memory.md`, "Structure and formats") and filed as CS-97, and CS-1437 makes it the runtime's tile table.
- **The policy interface exists.** `TileSelection` (`streaming/Stepwise.ts:226`) has `select(root, rootGeometricError, view): SelectionResult` and optional members for terrain's imagery, prefetch order, expected load time and shadow casters (`selectCasters`). `SelectionResult` returns the tiles to draw, to request and touched, a priority per tile (lower first), mixed-LOD placeholders with the volumes they fill, stand-ins and tiles waiting for imagery. `createSelection`, a module function in `streaming/Tileset3D.ts` (line 1245), picks `StepwiseSelection` for `"stepwise"` and `BudgetedSelection` otherwise, a source may supply its own (terrain does), and `setPolicy` swaps it in place.
- **Four policies.** `Stepwise` (873 lines) reproduces 1.x's traversal. `Budgeted` (1,288 lines) skips levels, mixes LOD, prefetches a band around the frustum at twice the screen-space error, selects shadow casters, and weighs loading against camera motion (`worthLoading`, with `motionBenefit`). The globe's `GlobeStepwise` (`globe/GlobeStepwise.ts`, 777 lines) keeps 1.x's ancestor and sibling preloading, and `GlobeBudgeted` (`globe/GlobeBudgeted.ts`, 226 lines) extends `Budgeted` with fog in place of dynamic screen-space error and expands the quadtree as it visits it, under a wall-clock budget (`EXPAND_MS`, 4 ms, read with `performance.now()`): the globe's `select` mutates the tree and reads the clock.
- **Priority is bands plus distance.** `Budgeted`'s request priority is a band (base, intermediate, frontier, occluded, background, prefetch, caster) plus distance in meters (`Budgeted.ts`, the band constants near its top).
- **Once per view, over one tree.** The tick (`streaming/tilesetUpdate.ts`, `update`) runs the policy for each view in turn, merges requests by the lowest priority, ORs each view's bit into the masks, then selects casters after all views within one `CasterRoom`. The views are built once per world and anchor per tick (`scene/tileSelection.ts`, `selectionViews`) and shared by the tilesets under that anchor.
- **What the views carry:** frustum planes (float64), position and cartographic position, the ellipsoid, the screen-space error's terms, caster planes from the shadow cascades (read from the renderer's view state), the occlusion state for the camera, prefetch planes and motion (`cameraAhead` and `motionOf`).
- **Prediction, as built:** a camera moving steadily is extrapolated one second ahead (`PREFETCH_AHEAD_SECONDS`, `scene/tileSelection.ts:67`) to place the prefetch frustum; the prefetch band waits behind the tileset's visible requests (`prefetchAfterVisible`); and loading in motion is weighed against the tileset's recent load time. **Not built:** flight destinations (the `flight-philadelphia-tokyo` scene measures the case), deadlines and earliest-deadline-first order, and a prefetch band sized by its hit rate.
- **Several views, as built:** each view has its own selected set, and loads are deduplicated over one shared cache, so a view may draw what another loaded (`Budgeted`'s opportunistic ratio, off by default). **Not built:** view weights. No code names one; only `Want.benefit`'s comment in `source/types.ts` and the design note do.
- **Occlusion is GPU feedback, late.** The renderer tests tile boxes against its depth pyramid (`streaming/occlusion.ts`: at most 8,192 queries, a tile counts as occluded after 2 ticks, a result is stale after 8), and a stale result "can delay a refinement by a tick or two" (`streaming/occlusion.ts:7`). Analytic occluders (the body's horizon) are a separate interface (`Occluder`).
- **View-dependent drawing:** LOD transitions run a geomorph clock (`streaming/transitions.ts`), curvilinear anchor maps cache drawn volumes per tile (`streaming/tileCurvilinearMap.ts`, 662 lines), and mixed LOD draws an ancestor only inside its missing descendants' boxes.
- **Non-view clients:** ray queries request the most detailed tiles along rays at priority -1, purpose `"sample"`, pinned until released (`streaming/tilesetQueries.ts`, `serveQueries`), for `sampleHeightMostDetailed` (`scene/heightCaptures.ts`). Terrain's height sampling reads loaded tiles only and requests nothing. Clamping reads loaded content after the tilesets update. Nothing selects for physics, and no "region of interest" exists in code.

### 3.2 Caches, budgets and requests

- **A cache per tileset.** `cacheBytes` 512 MiB and `maximumCacheOverflowBytes` 512 MiB by default (`streaming/Tileset3D.ts:585-593`); `Globe extends Tileset3D`, so it gets the same. Over budget, eviction walks the coldest tiles first (casters, then cold tiles), spread over ticks, and the screen-space error rises 1.02× per tick while over and relaxes 1.02× while under (`streaming/tilesetUpload.ts`, as 1.x does). A world's GPU pool pressure also drives eviction (`streaming/tilesetEviction.ts`).
- **The seam's budget is built but unused by tilesets.** `BudgetArbiter` (`source/budget.ts`) grants wants by class (`now`, then `refine`, then `prefetch`, the idle class), then benefit per cost with aging, over one byte budget (1 GiB by default, which CS-321's answer replaces with a measured default) and a slot window per origin. Its only content client is the glTF source (`gltf/GltfSource.ts`). Nothing under `streaming/` or `globe/` imports `source/`.
- **One tileset, one world.** A tileset added to a second world throws ("A tileset belongs to one world: load it again for this one", `streaming/Tileset3D.ts:754-757`), as CS-1554 A chose. The decode cache that worlds would share (CS-1558) isn't built.
- **One request scheduler per engine, with no queue.** `RequestScheduler` (`streaming/RequestScheduler.ts`) keeps a window per origin, seeded by protocol (at most 6 on HTTP/1.1) and adapted by throughput and latency, holding back while uploads back up. It holds no priority queue: each tileset sorts its own requests by priority and depth and takes free slots in update order (`streaming/tilesetLoad.ts`), and tilesets update in rotating order so none starves the shared upload budget (`scene/tileSelection.ts`). A load no view touched for 30 ticks is aborted (`CANCEL_AFTER_FRAMES`, `streaming/tilesetUpdate.ts:128`).

### 3.3 Decoding

- **Every decode is a job.** A tile's content decodes as a `gltf` job on `Jobs` at its request priority (`scene/engineContent.ts`, `decodeTileContent`), and terrain's as `terrain` jobs (`globe/TerrainSource.ts`), on a pool of at most 4 workers. The job fetches its own bytes through a proxy to the page's provider; the worker never calls `fetch` itself (`io/workerFetch.ts`). Taking fetching out of decode jobs is the job system's next step 4 (`docs/design/job-system.md`).
- **What the worker parses** (`io/gltfParse.ts`, 1,605 lines): glTF and GLB, b3dm, i3dm (external glTF included) and cmpt; meshopt, Draco, images (`createImageBitmap`) and KTX2 with Basis transcoding. `pnts`, `vctr` and `geom` are refused as "deferred until the vector renderer" (`io/composite.ts`), and the tile draws empty. Every count a file states is bounded first (`io/contentLimits.ts`, `docs/design/job-system.md`, "Hostile content and hung workers").
- **The decoders** (`io/decoders.ts`), each loaded on first use in each worker: Draco from `draco3d` 1.5.7 (Emscripten); the Basis transcoder 2.0 vendors in `io/ThirdParty/`; `ktx-parse` in JavaScript; meshopt from `meshoptimizer` 1.3.0's decoder. Their sizes are in section 12.
- **What crosses back:** every mesh stream's buffer, images as `ImageBitmap`s or compressed mip levels, instance matrices and batch IDs, transferred, not copied. Terrain's kept heights go in a `SharedArrayBuffer` when the page is isolated (`io/sharedMemory.ts`).
- **The apply phase** (`Engine.loop`, `jobs.apply(jobBudgetMs)`, 4 ms) puts a tile's decoded content in its tileset's upload queue; the upload runs in the tileset's update, under the engine's upload budget.
- **Tileset JSON is parsed on the main thread:** the root (`Tileset3D.load`, `fetchTilesetJson` and `treeFromJson` in `streaming/Tile.ts`) and external tilesets (`streaming/tilesetLoad.ts`), whose trees are built under a per-tick budget (`treeBuildMsPerFrame`, 4 ms). Implicit tiling isn't supported: such a tile is marked "implicit tiling not supported yet: its tiles are not drawn" (`streaming/Tile.ts:387`). The runtime's `cesium-3d-tiles` crate is empty.

## 4. What moves, piece by piece: selection

Each row says where a piece goes and why. The rule behind every row: **what every viewer must compute the same way, from plain data, goes into the runtime; what reads or writes the GPU, the renderer's draw state or the host's network stays with the viewer.** A piece that is pure arithmetic over the tree, the views and the budget moves. A piece that needs a GPU result crosses as data in the next tick's inputs.

### 4.1 The tree and traversal

| Piece | Where | Why |
| --- | --- | --- |
| The tile tree as a table: bounds, geometric error, refinement, children, content keys, a string table | **Runtime** (CS-1437) | Decided by CS-1436 B; the session walks it where it lives (section 6.2) |
| Implicit tiling and subtrees, S2 and cylinder volumes (CS-272's tree parts) | **Runtime** | The table must agree with implicit tiling (CS-1437's overlap note); subtrees are parsed like tileset JSON; S2 and cylinder volumes are visibility tests like the others. CS-272's content parts (multiple contents per tile, metadata) are in 5.2, and section 11.2 recommends what happens to CS-272 |
| Multiple contents per tile (designed in `tile-selection-and-memory.md`, "Structure and formats") | **Runtime** | A table row carries several content keys; each content is its own request and decode job, and the tile counts as loaded when all its contents are. Drawing them is the engine's |
| Terrain's tree: the quadtree, `layer.json` availability, expansion as tiles are visited | **Runtime** | One pipeline; today's `GlobeBudgeted` expands the tree inside `select` under a 4 ms clock (section 3.1), which in the session becomes the session's own work, off the engine's thread |
| Transcoded sources' trees (MVT's z/x/y, the tiler's tree for an untiled source) | **Runtime** | One pipeline; CS-1755's tiler already builds them in the runtime |
| Per-tile state: resident, loading, failed, last drawn per view, hold, touch order | **Runtime** | It is read and written by every traversal step; keeping it with the table is what makes the tick small (section 6.1) |
| Visibility: frustum, the body's horizon (analytic occluders), clip and exclusion volumes, availability at the scene time | **Runtime** | Arithmetic over plain inputs (planes, the ellipsoid, volumes); availability comes from the time side channel (CS-1788) |
| Screen-space error, dynamic screen-space error, fog, the memory-raised threshold (`thresholdRaise.ts`) | **Runtime** | Arithmetic every policy shares; `Stepwise` needs 1.x's exactly for L1 |
| Bounding-volume math (`volumes.ts`, 1,054 lines) | **Runtime** | Pure math that must match 1.x for parity; CS-1783's note says intersections and bounding volumes "go where tile selection goes, which CS-1649 decides" (`docs/design/cesium-runtime-shared-math.md`) |
| The policies: `Stepwise`, `Budgeted`, the globe's variants, others | **Runtime** (section 7) | The owner's note |
| Mixed LOD: which ancestor stands in, clipped to which missing descendants' boxes | **Runtime** decides; **engine** draws | The choice is selection's; clipping a draw per fragment is the renderer's |
| Hold and stability: a coarse tile kept until its region completes, hysteresis | **Runtime** | It is selection's rule, and the same for every viewer |

### 4.2 What the renderer feeds back

| Piece | Where | Why |
| --- | --- | --- |
| The occlusion test against the depth pyramid | **Engine** | It runs on the GPU. Its result, occluded or not per tile with its age, crosses in the next tick's inputs (section 6.1), as Native takes it from the renderer through its occlusion proxies (S4) |
| Coverage per tile (pixels, from the same pyramid; designed, not built) | **Engine** measures; **runtime** weighs | A benefit term (`tile-selection-and-memory.md`, "GPU coverage feedback") |
| Shadow caster planes from the cascades | **Engine** computes; **runtime** selects casters | The cascades are the renderer's; choosing casters within room is selection's (`selectCasters`) |
| GPU bytes per upload, pool pressure | **Engine** measures; **runtime** counts | The budget needs bytes; only the engine can measure GPU bytes (CS-322's ledger) |
| LOD transitions (fade clocks), geomorphs, curvilinear warps | **Engine** | The owner's note keeps geomorphs and curved-map warps with each renderer. Selection reports a tile entering or leaving; the renderer runs its clock and its vertex stage. A curvilinear map that moves drawn volumes reports the moved volumes per tile as feedback, so culling sees what is drawn (`tileCurvilinearMap.ts` caches them per tile today) |

### 4.3 Prediction, several viewports, and clients that aren't views

| Piece | Where | Why |
| --- | --- | --- |
| Camera motion: velocity, the steady-motion test | **Engine** measures; **runtime** predicts | The camera is the engine's; extrapolating it into predicted views is arithmetic every viewer needs. Today `cameraAhead` does both in `scene/tileSelection.ts` |
| Flight destinations | **Engine** states (a flight's end camera and arrival time, as a view input); **runtime** predicts | Only the engine knows a flight; preloading for it is 1.x's flight-destination preloading made a general prior (`tile-selection-and-memory.md`, "Prediction") |
| Deadlines and earliest-deadline-first order | **Runtime** | A deadline is the time until a tile becomes visible along the predicted motion, a property of the tree and the prediction |
| The prefetch band and its size by hit rate (CS-320) | **Runtime** | Only the session sees which prefetched tiles were drawn and which were evicted unused |
| The thrash rate (CS-320) | **Runtime** | Evictions followed by requests for the same tile within seconds: the session's own record |
| Several views, each with its own draws | **Runtime** | As today: one pass per view over one tree, merged |
| View weights and fair queueing across views and tilesets (CS-318) | **Runtime** | Arbitration over every content's wants is the session's; Native's view groups carry a weight for the same purpose (S3). Defaults follow pixel area; the host sets them |
| Linked views (`architecture.md`'s `ViewLink`) | **Engine** | They make cameras; the session sees the cameras they made |
| Interest regions for physics, rays, heights and clamping (CS-672, CS-1741) | **Engine** states; **runtime** selects | A non-view client asks for full detail where it needs it: a volume, an error in meters rather than pixels, a class, a weight and a deadline. The session selects and pins for it as for a view, reports which tiles meet it and whether it is met, and draws nothing for it. Today's `serveQueries` (rays at priority -1) becomes one kind of interest. Native's `registerLoadRequester` is the same idea (S2). Decision 10.5 |
| Queries over what is resident: picks, rays, heights, clamping, colliders | **Engine** | The seam's rule: queries run on what the engine holds (`content-source-seam.md`, "Queries run on what the engine holds") |

### 4.4 The budget and the cache

| Piece | Where | Why |
| --- | --- | --- |
| The byte budget's size | **Host** | CS-321: the host sets the bytes, and the engine never resizes them |
| Arbitration across every source (classes, benefit per cost, aging, per-origin slots) | **Engine's `BudgetArbiter`**, with the session as one client (recommended); or the runtime | Decision 10.2. Sources that don't use the session (glTF files, USD, live feeds, a host's own) still ask the engine's budget, so it stays the one ledger; the session asks for its contents' wants in aggregate, by class, and receives one grant |
| Arbitration among the session's own contents, views, worlds and origins, inside its grant | **Runtime** | It is where every tile's benefit and cost are known; CS-318's fair queueing and the cross-tileset scheduling the design note proposes live here |
| Which tiles to evict, and when | **Runtime** | Touch order and working-set rules are selection's; CS-320's working-set eviction needs the session's record |
| Freeing GPU memory, and acknowledging it | **Engine** | GPU memory is the engine's (section 6.4) |
| Decoded CPU copies kept after upload (the decode cache, CS-1558) | **Engine** | `scene-model.md` designs it as the engine's pool, shared across worlds and charged to the engine's budget; the session doesn't hold decoded tiles (section 6.4) |
| One cache and budget across worlds | **Runtime** session per engine; selection per (content, world) | CS-1554 A keeps content under one world, with its own selection; one session per engine holds every world's contents, so their wants meet in one arbitration and one ledger, and the decode cache is what worlds share, as the owner's note asks ("one cache and one memory budget across every world and view in an engine") |
| Scene items across worlds (CS-572, `docs/design/scene-model.md`): one tileset opened in a second world | **Runtime** for the second content's selection and state; **engine** for the shared decode | Under CS-1554 A, the second world's open is a second content in the same session, with its own per-tile state, selection and scene time. Its tileset JSON, subtrees and payloads are decode jobs, so they can hit the engine's decode cache (CS-1558 caches "the plain-data result of one decode job"), and the second open decodes nothing again. Its uploads are its world's, as `scene-model.md` says. Whether two contents of one tileset share one tile table in the session's memory is a later saving that changes no contract: _Design_ |
| Decode-aware priority and shortest job first (`tile-selection-and-memory.md`, "Request scheduling") | **Runtime** | Both are terms of a want's cost: decode time estimated per format from the decode times the jobs report (in the tick's feedback), and size learned per level. They go with benefit per cost (CS-317, section 11.2) |
| The upload budget in milliseconds | **Engine** | Uploads are the engine's (6.4). Partly built: the engine's upload budget counts bytes and uploads per tick, and caps upload CPU time in milliseconds only while it catches up (`scene/uploadPacing.ts`, `uploadCpuMs`; `streaming/tilesetUpload.ts`) |

### 4.5 Requests

| Piece | Where | Why |
| --- | --- | --- |
| The request order: what to fetch next, by class, benefit per cost, deadline, aging, fair share per origin | **Runtime** | It follows from the wants; this is the "one priority queue per origin" the design note proposes, built once for every viewer |
| Cancels: what no view or interest wants any more | **Runtime** decides; **host** acts | Section 6.5 |
| The per-origin window: how many requests in flight, from protocol, throughput and latency | **Host** (recommended) | Decision 10.3. It reads the host's network: Resource Timing's protocol in a browser, a native host's own stack; and `OriginHealth` (600 lines) handles `Retry-After`, stalls and timers on the host's clock. The window's arithmetic could move later as a plain model fed with timings |
| Fetching, credentials, proxies, retries | **Host** | The runtime does no I/O (CS-1457's note, section 4.4); CS-809's provider and the request path apply unchanged |
| Request priority on the wire (`fetch`'s `priority`, RFC 9218) | **Host**, from the class the runtime states | The class crosses with each request |
| Backpressure: never fetch faster than decode and upload drain | **Host** | Built: the request scheduler holds an origin's window while decoded contents wait for upload (`streaming/RequestScheduler.ts`). The session sees it only as requests not yet issued |

**Who owns the count of requests in flight per origin.** Three places hold a per-origin number today or in this design: `BudgetArbiter`'s `slotsPerOrigin` (a fixed 16 by default, `source/budget.ts`), the session's fair share per origin (above), and the host's window (`RequestScheduler`). Under 10.2's A and 10.3's A, one owns the count: **the host's window.** The arbiter stops keeping a number of its own and reads each origin's current window from the request path when it grants; the session's fair share divides the requests its grant allows on an origin among its contents and views, by weight, and never counts slots itself. _Design_, cheap to change.

### 4.6 What isn't 3D Tiles

- **Terrain** joins the pipeline as a tree source: its tree and availability in the table (4.1), quantized mesh decoded into decoded tiles (section 5), upsampling where a child is missing as a decode job over the parent's decoded tile, skirts in the decode. Its height queries stay the engine's (4.3). The globe stops extending `Tileset3D` (CS-1662).
- **Imagery** stays a `derived` source: its tiles follow the receivers' tiles. Which imagery tiles cover a terrain tile is CS-1809's protocol job; the session asks it when it selects a terrain tile, so imagery requests join the same order and budget. Compositing stays each renderer's (CS-1790).
- **Transcoded sources** (CS-1755) are `tree` sources whose index and tiles come from the runtime's readers and tiler, through the same session and decode jobs.

## 5. What moves, piece by piece: decoding

Every decode is a pure job on the worker pool, as today: bytes in, a result out, no state kept. The session's state is selection's, not decoding's (section 6.2).

### 5.1 Tileset JSON and subtrees

**Runtime** (CS-1436 B, CS-1437): parsed and flattened in a decode job into tile-table rows plus a string table, which the session takes in its next tick. External tilesets and implicit subtrees go the same way. The engine stops parsing tileset JSON on its thread (today's root and external parses, section 3.3).

### 5.2 glTF and 3D Tiles payloads

**Runtime**, into the decoded tile (CS-1787 D, CS-1795): glTF and GLB, b3dm, i3dm, cmpt, and pnts (which 2.0 refuses today), with their batch tables and `EXT_mesh_features` and `EXT_structural_metadata` read into the decoded tile's feature IDs and property tables. One structure for every source is the owner's answer, so a glb and an MVT tile reach the engine the same way. Decoding pnts here doesn't draw it: point clouds draw through CS-276 (WebGPU) and CS-1630 (WebGL 2), which read the decoded tile. CS-272's content parts (every content of a tile, `3DTILES_metadata`) are read here too.

What moves with the parser:

- **The content limits** (`io/contentLimits.ts`): every count a file states bounded before anything is allocated for it, and one work budget per content. Ported, with the same constants, so a hostile tile meets the same bounds in the runtime as in TypeScript today. The runtime's decoder is the parser of untrusted input, inside the worker's sandbox (CS-1792).
- **Feature ID and count checks** (CS-970): in the runtime's decoder, where the tables are read, so every viewer gets checked tiles. The engine's trust boundary still reads the decoded tile once by schema (section 6.6), so a decoder bug doesn't name another item's features.
- **Instancing** (i3dm, `EXT_mesh_gpu_instancing`): instance matrices as float64 relative to the tile's origin, in the decoded tile.
- **B-reps** (`BENTLEY_brep`, read in `gltfParse.ts` today): stay with the engine's B-rep path until the B-rep sink (content-source-seam.md's follow-up 7) says what a source hands it. The decoded tile carries the extension's buffers through, unparsed. _Design_, cheap to change.

### 5.3 Draco, meshopt and KTX2 with Basis

**Runtime**, inside the payload decode, so a decoded tile's accessors are always plain. Placing it in the runtime doesn't decide how each is built: CS-811 asks whether 2.0 builds upstream Basis Universal and Draco to WebAssembly from pinned source, adapts a Rust implementation, or writes its own, and needs this design. This note's part:

- The decode runs in the same job as the payload, so a compressed buffer never crosses to the engine.
- Each heavy decoder loads as its own module on first use, as today and as CS-1792 asks for heavy formats. Sizes today: Draco about 280 KiB, the Basis transcoder about 490 KiB, meshopt's decoder about 28 KiB (section 12), against the runtime's 15 KiB module.
- **KTX2 and Basis need the viewer's texture formats:** which compressed formats the device takes (BC7, ASTC, ETC2) is an input to the decode job, as `SourceHost.textureTarget` is today. Transcoding stays in the job; nothing GPU-specific enters the runtime beyond that list.
- Any crate CS-811 picks gets CS-1792's security review before it's taken. Whether mature Rust decoders exist for the three: _can't tell_ from what this note read; CS-811's survey reads them.

### 5.4 PNG, JPEG and WebP images

**Engine** (recommended; decision 10.4). The decoded tile carries an image's bytes and media type; the viewer decodes them with its platform's decoder: `createImageBitmap` in the worker today (`io/gltfParse.ts`), and a native engine's own image path. Reasons: the browser's decoder is already off the page's thread and needs no code shipped; an image crate in the runtime would be a new parser of untrusted input to review and ship for a job the platform already does; and a native engine (Unreal, Unity) has its own. The other way, decoding in the runtime for hosts that lack a decoder, stays open as an option.

### 5.5 Terrain and transcoded content

- **Quantized mesh and heightmaps:** **runtime**, into decoded tiles with skirts, normals and the heights terrain queries keep, as CS-1790's first stage places terrain decoders. Upsampling a missing child is a decode job over the parent's decoded tile. Geomorphs stay the renderer's (4.2): the decoded tile carries the parent heights a morph needs, as data.
- **MVT, PMTiles, GeoJSON, KML, CZML, GeoParquet, OGC API Features:** **runtime**, CS-1755's readers and tiler, into decoded tiles, through the same decode jobs.

### 5.6 What stays in the engine after a decode

- The apply phase, the decode cache (CS-1558), uploads under the upload budget, materials and textures, draws and their identity (CS-815), the edit layer, and every query over what is resident.
- Styling's evaluation stays the styling runtime's (CS-1131, CS-1793): a decoded tile's property tables are its input, unchanged by this design.

## 6. The seam

In the content-source seam's terms (`docs/design/content-source-seam.md`): the runtime's pipeline is what a `tree` source's selection and decoding run on. Every `tree` kind (`3d-tiles`, terrain's kinds, and the transcoded kinds of CS-1755's section 9.5) becomes a thin TypeScript `ContentSource` whose tree, selection and decode are the runtime's; its `update` feeds the session and applies its outputs; its decoders are the runtime's job types; its output goes through the sinks as today. `whole`, `derived` and `push` sources, and a host's own sources, don't use the session and keep the seam as it is.

### 6.1 What crosses, as which buffers

Two kinds of traffic, with different shapes.

**The tick (small, every tick).** Inputs and outputs are plain data in typed arrays, one payload format each, versioned (CS-1779):

| Direction | What | As |
| --- | --- | --- |
| In | Views: id, world, frustum planes, position, direction, pixel size (screen-space error denominator), weight, motion (velocity, a flight's destination and arrival) | A `Float64Array` per field group, a row per view |
| In | Interest regions: id, world, a volume, an error in meters, a class, a weight, a deadline | As views |
| In | The grant: bytes the engine's budget allots to the session this tick, by class (section 4.4), and the requests it may issue on each origin, from the host's window (section 4.5) | A few numbers, and a row per origin |
| In | Feedback from the renderer: occlusion and coverage per tile from the last tick's test, GPU bytes measured for each upload, upload and eviction acknowledgments, failed requests | Tile indices with a value column each |
| In | Arrived index data: a decode job's tile-table rows for an external tileset, a subtree, a transcoded source's index | The tile-table format (CS-1437), as the job returned it |
| Out | Draws per view: tile index, flags (hold, entering, leaving, mixed-LOD boxes) | Index and flag columns per view, boxes in a side array |
| Out | Requests, in order: tile index, content key, class, priority; cancels; evictions | Columns; content keys as indices into the table's string table |
| Out | Stats: tiles visited, selected, wanted, resident bytes, the phase's own time | A fixed record |

The tick's size grows with the views and the tiles selected and wanted, not with the tree, because the tree and the per-tile state stay where the session is.

**Decoding (large, per tile).** Bytes go in, and a decoded tile comes out, as today's decoders do:

- **In:** the fetched bytes, transferred to the worker that decodes them, then copied into the WebAssembly module's memory. A module can't take an `ArrayBuffer` as its memory, so this copy is the boundary's (`cesium-runtime/wasm/cesium_runtime_jobs.js` copies a column in and out today, _checked_).
- **Out:** the decoded tile's buffers, copied out of the module's memory into fresh `ArrayBuffer`s and transferred to the engine's thread. Transferring moves a buffer without copying it; copying it out of the module's memory first is the one copy a decoded tile pays.
- **Then:** the engine's apply phase hands the buffers to the upload as today; the GPU upload is a copy either way.

Section 8.2 counts the copies against today's path.

### 6.2 On which thread: where the session lives

The pipeline's state (the tile table, per-tile state, policies' columns, prediction's history, the budget's ledger by tile) lives across ticks. Today's runtime promises "its job types and the plain data they take and return", with jobs as pure functions of their payload and no worker holding state between jobs (`cesium-runtime/README.md`, "How a viewer runs it", _checked_; `outside-sources-in-cesium-runtime.md`, section 3.3). Selection doesn't fit that rule without paying for it, so this is a decision (10.1). The options:

- **A. A session: a stateful handle, in a dedicated worker in browsers** (recommended). The browser binding starts nothing itself: the engine's worker pool gives the session one worker of its own (the host owns threads, CS-1457's note, section 4.3), and the session's state lives in that worker's module memory for its life. Each tick the engine posts the tick's inputs and reads the outputs the session posted for the previous tick, so selection is one tick behind the camera at most, and the engine's thread spends only the post and the apply. A native host calls the same handle in place, on one thread at a time, one call per tick, through the C interface once CS-1779's answer is amended to take a session type (section 10.1). Decoding stays pure jobs on the pool.

  **How draws keep up with the camera under A.** The draw lists lag one tick too, not only the requests. So the session selects each view's draws against a frustum widened by the view's predicted motion over one tick (the prediction of section 4.3 gives it), and the engine tests each listed tile's box against the current tick's camera before drawing it. A resident tile that enters the view during a fast turn is already in the list, and draws on the tick it enters. A tile outside even the widened frustum draws a tick late, and every tile's screen-space error is the previous tick's. The other way is to draw the predicted frustum's list as it stands, with no test on the current camera; it draws tiles the camera didn't reach when the prediction misses. _Design_, cheap to change; `motionFlip` measures what is left.
- **B. Pure jobs, with the state passed in each tick.** It keeps the runtime's rule, but every tick copies the whole tree and its state into a module and back out: a cost that grows with the tree, every tick, where A's grows with the views.
- **C. The session on the engine's thread, in place.** No latency and no tick messages, but the selection's time stays on the engine's thread (whatever Rust saves over today's TypeScript: _can't tell_), and a hostile tileset's tree is parsed and walked in the engine's thread rather than the sandbox. In worker mode (the façade) the engine's thread is itself a worker, so C is A without the hop there.
- **D. A, with shared memory where the page is isolated.** The tile table and the tick's outputs in a `SharedArrayBuffer` read in place. It needs the module built for shared memory, two builds, and isolation stays optional (`docs/design/job-system.md`, "Shared memory, detected", _checked_). Later, if A's messages measure as a cost.

Why A: the tree lives with the code that walks it, so nothing proportional to the tree crosses per tick; the parsing and walking of untrusted trees runs in the sandbox CS-1792 asks for; the engine's thread keeps only the post and the apply; and the native binding is the same handle with no worker. What A costs: one tick of latency in requests and in draws, which prediction (section 4.3), the widened draw lists above and the hold rules exist to cover, and which `motionFlip` and time to settle measure (section 7.4); larger draw lists by the widened margin; one worker taken from the pool; and an amendment to the runtime's contract, which section 10.1 names: CS-1779's answer, CS-1457's section 4.3 and CS-1755's section 3.3. A also lets a transcoded source's index (a PMTiles directory, a GeoParquet file's row groups) live in the session rather than passing back and forth with each job.

### 6.3 One tick, in order

1. **Engine, apply phase:** read the session's outputs for the last tick. Cancel what it dropped, evict what it evicted (free GPU memory, ack), queue its requests into the request path in its order, and hand its draw lists to the draw path.
2. **Engine, after the camera layer:** gather this tick's views (with motion), interest regions, the budget's grant, and the feedback the renderer produced (occlusion and coverage from the last test, GPU bytes of uploads); post them.
3. **Session:** apply arrived index data and feedback; predict; run each content's policy for each world; arbitrate wants within the grant across contents, views and origins (classes, then benefit per cost, then aging); choose evictions; post the outputs.
4. **Request path (host):** issue requests in the session's order as each origin's window allows (section 4.5); fetch through `host.fetch`; hand bytes to decode jobs at the want's priority.
5. **Worker pool:** decode jobs return decoded tiles (and, for tileset JSON and subtrees, tile-table rows for the session).
6. **Engine, apply phase (next tick):** decoded tiles go to the decode cache (CS-1558) and the upload under the apply budget, as CS-87 built it.

### 6.4 Who owns memory

- **The tree and per-tile state:** the session, in its module memory, counted in its stats so the host sees them. A tree of a hostile tileset is bounded by the tile table's own limits (CS-1437's format; today's `io/contentLimits.ts` limits ported, section 5.2).
- **Bytes in flight and decoded tiles:** the host's, from the moment a decode job returns them (outputs released by the caller, CS-1457's note, section 4.4; in a browser, a transferred buffer is simply the engine's).
- **Decoded CPU copies kept after upload:** the engine's decode cache (CS-1558), as `docs/design/scene-model.md` designs it: one pool per engine, shared across worlds, charged to the engine's byte budget. The session doesn't keep decoded tiles; it knows each tile's bytes from the feedback, so its budget counts them.
- **GPU memory:** the engine's, always. The session chooses evictions; the engine frees, measures and acks. A tile isn't counted free until the ack arrives.

### 6.5 Who owns cancellation

- **The session decides** what is no longer wanted (deselected, evicted, its content closed) and lists it in the tick's cancels.
- **The host acts:** a queued request is dropped, an in-flight fetch is aborted through its `AbortSignal`, a running decode job is canceled as Jobs cancels today (`docs/design/job-system.md`, "Cancellation", _checked_), and a result that arrives anyway is dropped in the apply phase. A decode job is a pure function, so canceling it means not running it or dropping its result (CS-1457's note, section 4.3).
- **Closing a content** cancels everything it has in flight, as `ContentSource.destroy` does today, and the session drops its rows.

### 6.6 Errors and hostile input

- **Errors are values** at the boundary, and no panic crosses it (CS-1457's note, section 5.2; CS-1781).
- **A content's failure is that content's,** reported by its label, never by its URL or its text (the seam's closed-text rule, `docs/design/trust-boundary.md`'s I3).
- **The engine's trust boundary still reads the session's outputs and the decode jobs' results once, by schema** (CS-1188): the runtime is first-party code, but its outputs carry counts and indices that came from content.

## 7. Selection as a policy interface

_Decided_ that selection is a policy interface in the runtime, selectable and configurable per tileset or source (the owner's note, 2026-12-05). Its shape is _Design_.

### 7.1 What a policy is, and what it isn't

A policy decides, for one content in one world, which tiles each view draws, which it wants loaded and how much each is worth. Everything around that is the session's, shared by every policy, so policies compare fairly and a new one is small:

| The session's (every policy shares it) | The policy's |
| --- | --- |
| The tile table, per-tile state, touch order | Which tiles to visit, and in what order |
| Visibility tests (frustum, horizon, occlusion feedback, clip volumes) and screen-space error, as functions a policy calls | Its refinement rule: when a tile is replaced, skipped, held or mixed |
| Prediction: predicted views and deadlines (section 4.3) | How it weighs prediction, prefetch and casters |
| The tile-level budget: classes, benefit per cost, aging, fair sharing across contents, views and origins | The benefit it states for each want (screen-space error removed, coverage, its own terms) |
| Requests, cancels and evictions from the wants | Its options |
| Stats per tick, and the record Dyno reads | Its own stats, by name |

As a sketch, to fix ideas:

```rust
// Sketch, not an API.
pub trait SelectionPolicy {
    /// One content, one world, one tick. Reads the tree and the tick's inputs,
    /// writes draws per view and wants; never fetches, allocates GPU memory or blocks.
    fn select(&mut self, ctx: &SelectContext, out: &mut SelectOutput);
    /// Options changed between ticks (a new screen-space error target, say).
    fn configure(&mut self, options: &PolicyOptions) -> Result<(), OptionError>;
}

pub struct SelectContext<'a> {
    pub tree: &'a TileTable,          // CS-1437's table, every source's tree
    pub state: &'a TileStates,        // resident, loading, failed, last drawn per view, hold
    pub views: &'a [ViewInput],       // frustum, position, pixel size, weight, motion
    pub interests: &'a [Interest],    // volumes with an error in meters (section 4.3)
    pub predicted: &'a [PredictedView], // the session's prediction, with deadlines
    pub feedback: &'a Feedback,       // occlusion, coverage, GPU bytes, from the renderer
    pub time: SceneTime,              // availability from the time side channel (CS-1788)
}

pub struct SelectOutput {
    pub draws: Vec<ViewDraws>,        // per view: tile, flags (hold, transition, mixed-LOD boxes)
    pub wants: Vec<Want>,             // tile, class (now, refine, prefetch), benefit, deadline
}
```

A policy holds no tile memory of its own beyond what it declares in the per-tile state's policy columns, so the session counts every byte, and switching a content's policy between ticks drops nothing resident.

### 7.2 Chosen and configured per tileset or source

- **At open:** a content names its policy by id (`"budgeted"`, `"stepwise"`, or a registered one) and its options as plain data, versioned with the session's payload formats (CS-1779). The engine's `TilesetOptions.policy` and its options today map onto it one for one.
- **Between ticks:** the host may change a content's options or its policy. The session keeps the per-tile state; a policy's own columns reset.
- **The options a host sets** (the owner's note names them): the screen-space error target, budgets (a content's share of the grant, its cache cap), prediction (on, off, its horizon), view weights (per view, the session's), and each policy's own (for `Budgeted`: skip levels, mixed LOD, prefetch and caster error scales, the opportunistic ratio; for `Stepwise`: 1.x's options as 1.x names them).
- **Registering another policy** is a Rust crate in the runtime's workspace, built into the module, behind the same trait. A policy is code, so it is never loaded from content or from a host at run time (CS-1778, CS-1671 A). Whether outside crates may add policies is for the runtime's own repository (CS-1779), later.

### 7.3 The policies

- **`Budgeted`, complete.** Today's policy and the globe's variant as built (section 3), plus what `docs/design/tile-selection-and-memory.md` designs and isn't built: benefit per cost refinement under one budget (its "Budget-driven refinement"), multi-view weights and fair queueing (its "Multi-view priority", CS-318), priority classes, aging and preemption of in-flight prefetch across tilesets (its "Scheduling across tilesets (to try)"), deadlines for tiles the camera's motion will reveal, a velocity prior and flight destinations (its "Prediction"), the prefetch band sized by its hit rate and the thrash rate as the budget's signal (its "Paging lessons", CS-320), silhouettes and coverage feedback as benefit terms (its "Visual quality signals", CS-319), and interest regions (section 4.3). Its "Request scheduling" and "Structure and formats" design five more parts, placed in section 4: decode-aware priority and shortest job first go in the session as cost terms (4.4); multiple contents per tile go in the table and the decode jobs (4.1); backpressure stays the host's request path, where it is built (4.5); and the upload budget in milliseconds stays the engine's, which uploads (4.4). Most of those are the session's, not the policy's (7.1), so `Stepwise` gets the ones that don't change its traversal.
- **`Stepwise`, for parity.** 1.x's default base traversal, as `packages/core/src/streaming/Stepwise.ts` reproduces it, held to L1 (`docs/design/parity.md`: at least 99% Jaccard of the selected tiles after load settles, against 1.x, _checked_). It is the oracle for the port: the runtime's `Stepwise` must match today's TypeScript `Stepwise` tile for tile on the same tree and cameras, which tests the tile table, the visibility tests and screen-space error before `Budgeted` moves.
- **Room for others.** Candidates the reading turned up, none designed here: a policy that reproduces Cesium Native's traversal (section 9); a pure benefit-per-cost greedy policy with no skip-level rule, as a comparison point for `Budgeted`'s rules; a policy for interest-only contents (physics with nothing drawn).

### 7.4 Dyno compares the policies on the same scenes

What exists, _checked_:

- **L1, selection parity** (`dyno lab selection`, `parity/selection.ts`): 1.x's `Cesium3DTileset` against 2.0's `Stepwise`, Jaccard over content URLs after settling, with several cameras as simultaneous views over one cache (`parity/selection.ts` sets three, plus the viewer's default framing).
- **L1′, `Budgeted` against `Stepwise`** (`dyno lab lod`, `parity/lod.ts`): per camera move and policy, requests, GPU bytes, time to settle and image error (FLIP) at 250 ms, 1 s and settled, against a fully refined reference. Its policies are chosen by `POLICIES`, and it already runs `stepwise`, `budgeted` with 4, 18 and 64 requests, and `adaptive`. On main it stops before measuring, because it reads the policy where it no longer lives; CS-568 fixes that, and the comparison needs it.
- **The suite's tile scenes** (`dyno measure start suite`): `terrain-rainier`, `osm-philadelphia`, `google-manhattan`, `nyc-buildings` and `aec-design-site`, each `cold-orbit` and `paced-orbit` (the scenes of run `2026-12-04T23-16-15-224Z-mac-apple`), with time to first content and to settle, bytes until settled, requests, CPU per frame, frame interval percentiles and hitches over 100 ms, and quality in motion (`motionFlip`).

What it takes, each a build item in section 11:

- **A policy axis in the suite.** Runs already carry configuration in their candidate's name (`+param.x=10+view.shadows=true` in run `2026-12-05T03-29-39-970Z-mac-apple`'s); a `tileset.policy` parameter, with the policy's options, lets one run compare `budgeted`, `stepwise` and any other on the same scenes and cameras.
- **An engine axis:** the TypeScript path against the runtime's, per policy, so each policy's move is measured before the TypeScript one gives way.
- **The pipeline's phases as metrics** (section 8.4): selection time per tick, decode time per tile on the worker, the apply phase's time, and the bytes copied across the boundary. Today's suite records none of them separately.
- **Scenes the designed parts need:** two views with unequal weights (CS-318's measure), two tilesets on one origin (terrain with OSM Buildings, terrain with Google; `tile-selection-and-memory.md`'s "Scheduling across tilesets" measure), a flight with a destination, and an interest region away from the camera (CS-1741's rockfall). Each states its metric: time until each tileset's visible tiles settle and time visible requests wait behind prefetch; FLIP at 250 ms and 1 s; time until the interest region is resident at its error.

Metrics for the comparison, by question: image quality while loading and settled (FLIP at 250 ms, 1 s and settled; `motionFlip`), what it costs (bytes until settled, requests, the thrash rate once CS-320 adds it), how fast (time to first content and to settle), and what it does to each tick (CPU per frame, frame interval p95, hitches over 100 ms, and the phase metrics).

## 8. The costs that decide it

The owner set the direction (selection and decoding move); what the costs decide is how (section 6.2's options), and when each TypeScript part gives way (section 11's gates). Each cost below is measured, cited, or "can't tell" with the build item that measures it.

### 8.1 WebAssembly size and start time

- **Size, cited** (section 12, bytes on disk, uncompressed): the runtime's module today is 15,716 bytes. The decoders 2.0 already loads on first use are far larger: Draco's module is about 18 times that, the Basis transcoder's about 32 times, meshopt's decoder about twice. Moving their decoding into the runtime moves bytes 2.0 already ships; it doesn't add them, as long as each stays a module of its own (5.3).
- **Size of selection and the payload decoder in Rust:** _can't tell_. Nothing is built. Build items 1 and 3 (section 11) record it with the Lab's `stylingRuntime` instrument, which already records a package's raw and gzip bytes (`bench/suite/instruments.mjs`, `runtimeBytesRaw`, `runtimeBytesGzip`).
- **Start time:** the same instrument records "a started worker to a first job's answer, median" (`runtimeStartMs`) and a loaded job's time (`runtimeJobMs`). No run of it is recorded in the results store or `bench/results/`. This note queued one for today's module (Dyno measurement `m-2026-12-05T04-47-20-082Z-92c0`, `dyno lab stylingRuntime`), as the baseline a pipeline module is compared with. It was still waiting for a quiet machine when this note was written, so today's start time is _can't tell_ here; its run ID goes on CS-1649 when it lands.
- **What start time costs the pipeline:** under section 6.2's A, the session's worker starts once per engine, before the first tileset's first tick; under C, on the engine's thread. Either way it is paid once, beside the first tileset JSON's fetch, which it can overlap. How it compares with that fetch: _can't tell_ until build item 1.

### 8.2 Copies across the boundary

Counted from the code (section 3.3 for today; section 6.1 for the design), per tile. "Copy" means the bytes are written again; a transfer moves a buffer without writing it.

| Content | Today (TypeScript in the worker) | In the runtime |
| --- | --- | --- |
| glb with plain accessors | Parsed in the worker's JavaScript; streams transferred to the engine | Bytes copied into the module's memory; decoded buffers copied out, then transferred: **two copies of about the tile's size more than today** |
| glb with Draco or meshopt | Compressed buffers copied into the decoder's module memory and decoded buffers copied out (`decoders.ts` loads them as separate modules) | One copy in of the whole tile, one copy out of the decoded tile: **about the same count**; the decoder's own copies inside the runtime are module-internal |
| KTX2 with Basis | The same as Draco: into the transcoder's memory and out | About the same |
| PNG and JPEG | Decoded by `createImageBitmap` in the worker | Unchanged: the bytes pass through the decoded tile (5.4), one copy out |
| Tileset JSON and subtrees | Parsed on the engine's thread (`JSON.parse`, then `treeFromJson`), no copy, all of it on the engine's thread | Bytes copied in, table rows copied out and transferred, all off the engine's thread (CS-1436 B's reasoning: typed arrays transfer, a parsed object would be cloned) |
| A selection tick | None: selection runs in the engine's thread on its own objects | Under A: the tick's inputs and outputs, sized by views and selected and wanted tiles, not by the tree. Under B: the tree and its state, both ways, every tick. Under C: none |

So the boundary adds copies where today's decode is plain JavaScript over plain accessors, and adds none where a WebAssembly decoder already runs. Whether those copies cost anything a tick shows: _can't tell_. Build item 2 measures it: decode time per tile and bytes copied, the runtime against today's worker, on recorded tiles of each kind.

### 8.3 Today's selection and decode times

- **CPU per frame, measured, all of the engine's main-thread work together:** in run `2026-12-04T23-16-15-224Z-mac-apple` (2.0 against 1.147.0 on five tile scenes, each cold and paced orbits), 2.0's CPU per frame improved: the geometric mean of 2.0's ratio to 1.x was about two thirds, better in 7 scene-scenarios and worse in none. Time to settle was about four fifths of 1.x's and bytes until settled about nine tenths. Two guardrails broke: frame interval p95 was about one and a half times 1.x's, worse in 6, and hitches over 100 ms were about 1.6 times 1.x's count, worse in 4 (paced orbits of `terrain-rainier`, `google-manhattan`, `aec-design-site` and `nyc-buildings`).
- **Selection's own share of that:** _can't tell_. Dyno records no selection time: its metrics cover the whole tick (CPU per frame, frame intervals, hitches) and per-load totals, and the Lab's L1 and L1′ record tiles, bytes, time to settle and image error, not milliseconds of selection (`bench/suite/schema.ts`, `RunMetrics`; `bench/results/`, the Lab's `selection` and `lod` rows). One figure exists without a run ID ("Selection takes 2.75 ms on Google's tileset at 150 m", `docs/design/bodies-frames-and-engineering-coordinates.md:2018`), so this note doesn't use it. The job system's first slice concluded that "the cost that remains is selection, on the main thread" (`docs/design/job-system.md`), also without a run. CS-96 (a fresh main-thread profile of tile selection) is planned and not done.
- **Whether selection causes the hitches above:** _can't tell_. Moving selection off the engine's thread (6.2's A) takes it out of the engine's tick whatever its share; whether the hitches go with it is what build item 1's phase metrics and the suite's `over100` show.
- **Decode time per tile:** _can't tell_ from Dyno. The engine times each load's stages at run time (`streaming/pipeline.ts`, `STAGES`: queued, network, worker, decode, upload wait, upload) and the worker times each decode (`decodeMs`, `io/worker.ts`), but no Dyno metric records them. Build item 1 makes them metrics.

### 8.4 What the measurements would change

| If | Then |
| --- | --- |
| The runtime's decode (build item 2) is slower per tile than today's worker for plain glb, by more than its copies | The payload decode still moves (one pipeline is decided), and the gap is a fix in the runtime before the TypeScript decoder gives way; the owner hears it with the run IDs |
| The session's tick latency (6.2's A) shows in `motionFlip` or time to settle against today, beyond Dyno's noise band | Prediction's horizon grows by a tick first; if that doesn't close it, 6.2's C (in place on the engine's thread) or D (shared memory) comes back to the owner |
| A's tick messages cost more than selection saves on the engine's thread | D, where the page is isolated, comes back to the owner |
| The pipeline's module start (8.1) is long beside the first tileset JSON's fetch | The session's worker starts with the engine, before the first tileset |

## 9. What Cesium Native would share (offered, not asked)

Under CS-1778, how Cesium Native changes and how the plugins use it is a parallel project. This section says what the runtime's pipeline would offer it, and where Native's own design already has the same seams. It plans none of Native's changes and asks nothing of its team.

**What Native has that lines up with this design** (S1 to S6):

| This design | Cesium Native today |
| --- | --- |
| The session's tick (section 6.3): views in, draw lists and requests out | `Tileset::updateViewGroup(viewGroup, frustums, deltaTime)` once per "render frame" (Native's term, S2) per view group, then `loadTiles()` (S2) |
| View weights and fair sharing (CS-318, section 4.3) | `TilesetViewGroup` is a `TileLoadRequester` with a weight; requesters get load opportunities in proportion to it (S3) |
| Interest regions for non-view clients (section 4.3) | `registerLoadRequester` lets other requesters "influence which tiles are loaded"; `loadTiles` serves "all height queries and TilesetViewGroup instances" (S2) |
| Occlusion as feedback from the renderer (section 4.2) | `TileOcclusionRendererProxy` reports `Occluded`, `NotOccluded` or `OcclusionUnavailable`, and `delayRefinementForOcclusion` waits for a result (S1, S4) |
| LOD transitions drawn by the renderer from selection's flags | `enableLodTransitionPeriod` and `lodTransitionLength` keep tiles loaded while the renderer fades them (S1) |
| Policy options per tileset (section 7.2) | `TilesetOptions`: screen-space error, simultaneous loads, ancestor and sibling preloading, `forbidHoles`, culling stages, cache bytes (S1) |
| Exclusion of tiles (clips, a host's own rule) | `ITileExcluder` (S5) |
| Decoded tile, then the viewer's upload | `IPrepareRendererResources`: `prepareInLoadThread`, then `prepareInMainThread` (S6) |
| The host owns threads and I/O | `ITaskProcessor` and `IAssetAccessor` (S6; CS-1457's note, section 2.1) |

So the shapes agree: Native already selects for weighted view groups and non-view requesters, takes occlusion from the renderer, and leaves fades to it. The differences are in what this design adds: one byte budget across tilesets (Native's `maximumCachedBytes` is per tileset, S1, as 2.0's `cacheBytes` is today), request classes and arbitration across tilesets (Native has no load-priority option, S1), interest regions with an error in meters, and prediction.

**What the runtime would offer it:**

- **The session through the C interface** (CS-1781, with CS-1779's answer amended to take a session type if 10.1 is answered A or C): open a session, add contents with a policy and its options, tick with views, interest regions, a grant and feedback, and read draw lists, requests and evictions. A thin Native's `Tileset` would hold one content in a session, and `updateViewGroup` would become one tick. Under CS-1777's B, that is what "Native as a thin shell" means for selection.
- **Decoded tiles** from the same decode jobs, called through the C interface on the host's own task processor. Converting a decoded tile into `CesiumGltf::Model` is a copy per tile (CS-1457's note, section 3, option B); the decoded tile is glTF-shaped, so the conversion is mechanical.
- **A policy of its own.** The policy interface has room for a third policy that reproduces Native's traversal, so a thin Native could keep its selection's behavior while sharing everything around it, and Dyno could compare it with `Budgeted` and `Stepwise` on the same scenes. Whether Native's traversal differs from 1.x's, and how, _can't tell_ from the headers read.
- **No shader code** in any of it (CS-1778).

**What this note asks of the Native team:** nothing.

## 10. Decisions for the owner

Each is written so the main session can file it as it stands. Each was checked with `hitld rights who` and `hitld precedent match`: the owner decides each, and no precedent fits. **The note settles none of them.**

### 10.1 Where does the tile pipeline's state live?

Selection's state lives across ticks, and the runtime's jobs today are pure functions with no state kept between them (section 6.2). A stateful session changes the runtime's contract with every viewer, and that contract is already settled in three places:

- **CS-1779's answer** (the owner, 2026-12-04): "A C interface over the same job types and plain-data payloads as the WebAssembly module". A session is not a job type. Under A or C the answer would read: job types plus one stateful session type, in the WebAssembly module and the C interface alike, with the session's tick inputs and outputs as versioned payload formats under the same versioning answer. CS-1781 builds the C interface from that answer, so it would build the session type too, or a later item adds it (section 11's item 11).
- **CS-1457's section 4.3** (`docs/design/cesium-runtime-and-cesium-native.md`): "Every call runs to completion on the caller's thread", in the browser as job types on the host's pool, and "a job is a pure function, so canceling means not running it, or dropping its result". Under A, a session call still runs to completion on the caller's thread, but the handle keeps state between calls, is called by one thread at a time, and in browsers holds one dedicated worker for its life rather than a pooled job. Cancellation inside the session is its tick's cancels list (section 6.5). Section 4.4 holds as written: inputs are borrowed, outputs are the runtime's until released, and the session's own memory shows in its stats.
- **CS-1755's section 3.3** (`docs/design/outside-sources-in-cesium-runtime.md`): "A worker never holds a source's state between jobs". Under A, a transcoded source's index may live in the session instead.

The options:

- **A. A session: a stateful handle, in a dedicated worker in browsers** (recommended). The tree and per-tile state stay in the session's module memory; the tick sends views, interests, the grant and feedback, and returns draws, requests and evictions, one tick behind the camera at most; a native host calls the same handle in place. Decoding stays pure jobs. **Amends** CS-1779's answer (job types plus one session type), CS-1457's section 4.3 (a stateful handle, one caller at a time, a dedicated worker in browsers) and CS-1755's section 3.3 (an index may live in the session).
- **B. Pure jobs, with the tree and its state passed in and out every tick.** **Amends nothing:** CS-1779's job-shaped interface, CS-1457's section 4.3 and CS-1755's section 3.3 stand. It pays a copy of the tree both ways every tick.
- **C. The session on the engine's thread, in place.** **Amends** CS-1779's answer and CS-1457's section 4.3 as A does (a stateful handle), without the dedicated worker. No latency and no messages; selection's time stays in the engine's tick, and untrusted trees are walked outside the worker's sandbox.
- **D. A, with shared memory where the page is isolated.** Amends what A amends. Later, if A's messages measure as a cost; isolation stays optional.

Costs under A, beside section 6.2's reasons: **one tick of latency,** in requests and in draws. Draws keep up with a fast turn because the session lists each view's draws against a frustum widened by one tick of predicted motion, and the engine tests each listed tile against the current camera before drawing it (section 6.2). A tile outside even the widened frustum draws a tick late.

Recommended: **A**, for the reasons in section 6.2. It is gated by section 8.4's measurements: tick latency in `motionFlip` and time to settle. When the main session files this decision, it links CS-1779 and CS-1457's note in it, so the owner sees what A and C amend.

### 10.2 Where does the engine-wide byte budget's arbitration live?

- **A. The engine's `BudgetArbiter` stays the one ledger; the session is one client** (recommended). The session asks for its contents' wants in aggregate, by class, receives one grant, and orders tiles inside it across contents, views, worlds and origins. Sources outside the session ask the engine's budget as today.
- **B. Arbitration moves into the runtime,** and every source, glTF files and a host's own included, asks the runtime's arbiter through the session.
- **C. Two budgets:** the host sets one for the session and one for everything else.

Recommended: **A**. The budget is the seam's contract with every source, not only tree sources; the session is where tile-level benefit and cost are known. Against B: sources with no tree would cross into the runtime to ask for bytes. Against C: CS-321's answer is one host-owned budget.

### 10.3 Where does the per-origin request window live?

- **A. The host's request path keeps it** (recommended): protocol, throughput, latency, `Retry-After` and backoff on the host's clock and network. The session orders requests; the host issues them as each window allows.
- **B. The window's model moves into the runtime** as plain arithmetic, fed with the host's timings each tick, so every viewer shares one model.

Recommended: **A** now, with B open later. The window reads the host's network (Resource Timing in browsers, a native stack elsewhere), and each viewer's network differs. B could follow once a second viewer wants the same model.

Under 10.2's A and this A, the host's window is the one count of requests in flight per origin: the engine's arbiter reads it instead of keeping its own `slotsPerOrigin`, and the session shares what its grant allows among its contents and views (section 4.5).

### 10.4 Who decodes PNG, JPEG and WebP images in decoded tiles?

- **A. Each viewer, with its platform's decoder** (recommended): the decoded tile carries the bytes and the media type.
- **B. The runtime,** with an image crate under CS-1792's review, so every viewer gets pixels.
- **C. Both:** the runtime decodes only for a host that asks.

Recommended: **A** (section 5.4). The decoded tile's format is a versioned payload (CS-1779), so this is a public commitment.

### 10.5 How do clients that aren't views ask for tiles?

Physics needs full-detail tiles where its bodies are, rays where they go, and heights where they're sampled (CS-672, CS-1741), not where the camera looks.

- **A. Interest regions** (recommended): a volume, an error in meters, a class, a weight and a deadline, beside the views, selected through the same policy and budget, pinned while held, and drawn by no view. The session reports whether each is met.
- **B. Extra views:** a non-view client makes a camera and a pixel error, and gets drawn tiles it doesn't draw.
- **C. A separate selection** for physics and queries, with its own budget.

Recommended: **A**. An error in meters is what a collider or a height needs; B makes them guess a camera, and C splits the budget the owner made one. Today's ray queries (`serveQueries`) become one kind of interest.

### 10.6 In what order does selection move, and when does the TypeScript path give way?

- **A. `Stepwise` first, then `Budgeted` as built, then `Budgeted`'s designed parts in the runtime only** (recommended). `Stepwise` is checked tile for tile against today's TypeScript `Stepwise` and at L1 against 1.x, which tests the table, visibility and screen-space error first. `Budgeted` as built is checked at L1′ and on the suite's tile scenes against today's TypeScript `Budgeted`. Each policy's TypeScript code gives way once its runs show no regression beyond Dyno's noise band, with run IDs. What `Budgeted` designs and hasn't built (section 7.3) is built in the runtime only.
- **B. `Budgeted` first,** since it is the default; `Stepwise` after.
- **C. Both at once,** behind an engine option, with the TypeScript path kept until both pass.

Recommended: **A**. It finds errors in the shared parts against the strictest oracle, and builds nothing twice.

### 10.7 What happens to CS-98, CS-464, CS-97, CS-449 and CS-96?

They plan to move TypeScript selection off the main thread (CS-98, milestone CS-464), over a transferable tile table (CS-97), after cutting its cost (CS-449) and a fresh profile (CS-96). Under 10.1's A, selection leaves the engine's thread by moving into the runtime.

- **A.** CS-97 merges into CS-1437 (the tile table is the runtime's); CS-98 and CS-464 close as overtaken by the session; CS-449 is dropped, since it cuts code that gives way; CS-96 stays as the baseline profile, using build item 1's phase metrics (recommended, under 10.1's A).
- **B.** Keep CS-98 and CS-464 as the fallback, in case 10.1's gate sends selection back to the engine's thread (10.1's C).
- **C.** Keep all of them as they are.

Recommended: **A**, if 10.1 is answered A; **B** otherwise.

## 11. Build items

For the main session to file, or to retarget onto existing items. Nothing here is filed, and every row is a recommendation. Two conventions:

- **Numbers are this note's.** A new item gets its CS ID when the main session files it. Until then, the rows and other sections name it by its number here.
- **Decisions are named by section.** "10.1" in a needs column means the decision item the main session files from section 10.1, and it becomes that item's CS ID once filed.

### 11.1 The items

Each row says whether it is new or an existing item. A new item is kind `work`, under milestone CS-1651 (in project CS-1648), except item 11, which goes in project CS-1648 beside CS-1781. Several depend on the answers in section 10, as their needs say.

| # | New or existing | Where | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | New. CS-568 makes L1′ run again, which the policy axis needs | Milestone CS-1651 | Dyno records the tile pipeline: selection time per tick, decode time per tile on the worker, the apply phase's time and bytes copied across the boundary as suite metrics; a `tileset.policy` axis with its options; and the runtime module's size and start in each run | CS-568 (CS-96 uses this item) |
| 2 | New. CS-1794 measures MVT and GeoJSON, not 3D Tiles payloads | Milestone CS-1651 | Spike: 3D Tiles payloads (glb with plain accessors, Draco, meshopt and KTX2; b3dm; i3dm) decoded into decoded tiles in the runtime against today's worker: decode time per tile, bytes copied, module size and start, measured in Dyno | 1 |
| 3 | New | Milestone CS-1651 | The tile pipeline's session in cesium-runtime: a stateful handle, the tick's inputs and outputs as versioned payload formats, the browser binding in a dedicated pool worker, and the engine's adapter in a `tree` source, with the tile table from CS-1437 | 10.1, CS-1437, CS-1795 |
| 4 | Existing: CS-1662's selection, split out of it or kept under it (section 11.2) | Milestone CS-1651 | `Stepwise` in the session, the globe's included: tile for tile with today's TypeScript `Stepwise`, and L1 at 99% or more against 1.x | 3, 1 |
| 5 | Existing: CS-1662, as item 4 | Milestone CS-1651 | `Budgeted` as built in the session, the globe's included: L1′ and the suite's tile scenes within Dyno's noise band of today's TypeScript `Budgeted`, with run IDs | 4, 10.6 |
| 6 | New. It decodes pnts, which CS-276 (WebGPU) and CS-1630 (WebGL 2) draw; it reads CS-272's content parts; CS-811 builds Draco and Basis for it | Milestone CS-1651 | glTF, GLB, b3dm, i3dm, cmpt and pnts decoded into decoded tiles in the runtime, with Draco, meshopt and KTX2 inside the job, multiple contents per tile and `3DTILES_metadata`, the content limits ported and CS-970's checks; images passed through as 10.4 decides | 2, CS-1795, CS-811, 10.4 |
| 7 | Existing: CS-1662's globe half ("`Globe` stops extending `Tileset3D`"), with CS-1319's height-grid job as its heightmap decoder | Milestone CS-1651 | Terrain in the pipeline: quantized mesh and heightmaps into decoded tiles with skirts, `layer.json` availability in the tile table, upsampling as a decode job; `Globe` stops extending `Tileset3D` | 4, 6, CS-1319 |
| 8 | Existing: CS-318 and CS-317, retargeted to the session (section 11.2). No new item | Project CS-194, as now | View weights, fair queueing, request classes, aging and preemption (CS-318); benefit per cost within the grant (CS-317) | 5, 10.2, 10.3 |
| 9 | New, for what CS-320 doesn't hold; CS-320 itself is retargeted (section 11.2) | Milestone CS-1651 | `Budgeted` completed, prediction: flight destinations as view inputs, deadlines in earliest-deadline-first order, and a velocity prior, measured on a flight with a destination (`flight-philadelphia-tokyo`) | 5 |
| 10 | New | Milestone CS-1651 | Interest regions: non-view clients ask the session for tiles by volume and an error in meters; today's ray queries move onto them; CS-672's physics region of interest uses them | 5, 10.5, CS-672 |
| 11 | New. CS-1781 builds the C interface over job types; this adds the session type to it | Project CS-1648 | The session and the decode jobs through the C interface, with CS-1781's C test program ticking one tileset and decoding its tiles | 3, 6, CS-1781, and 10.1 answered A or C with CS-1779's answer amended to take a session type |
| 12 | Selection's half: CS-1662's (its done-when has selection run in the runtime). The decoders' half: new | Milestone CS-1651 | Today's TypeScript selection and decoders give way, per policy and per format, once items 5, 6 and 7 show no regression in Dyno; `streaming/`'s policies and `io/gltfParse.ts`'s payload paths go | 5, 6, 7 |

### 11.2 Existing items to retarget

For the main session: a note on each item saying where it is now built, and the needs to add. None is changed here, and each waits on the answers named.

- **CS-318** (multi-view priority, view weights and fair queueing of an origin across tilesets; project CS-194). Note: built in the session's arbitration (sections 4.3 and 4.4), not in `streaming/`. Its detail, "Scheduling across tilesets (to try)", brings request classes, aging and preemption of in-flight prefetch with it. Its measure stands: L1′ on two tilesets sharing an origin and on two views with unequal weights. Needs: item 5, 10.2, 10.3.
- **CS-317** (budget-driven refinement, benefit per byte; CS-194). Note: benefit per cost within the session's grant, with decode-aware cost and shortest job first as cost terms (section 4.4). Its measure stands. Needs: item 5, 10.2.
- **CS-320** (paging: a thrash-rate metric, working-set eviction, a prefetch band sized by hit rate; CS-194). Note: the session's own record and eviction choice (sections 4.3 and 4.4); the thrash rate is a session stat that item 1's metrics record. Needs: item 5, item 1.
- **CS-319** (silhouette weighting and pixel coverage as importance; CS-194). Note: benefit terms in the session; coverage is measured by the engine and crosses in the tick's feedback (section 4.2). Needs: item 5.
- **CS-1662** (the tile-tree kit in cesium-runtime). Note: items 4, 5 and 7, and selection's half of item 12, are its scope. Split it into them, or keep it as their parent. Needs: item 3, 10.1, 10.6.
- **CS-1319** (a heightmap terrain decoder). Note: already the height-grid job in the runtime under CS-1790's answer; item 7 takes its output into the pipeline. Needs: unchanged.
- **CS-568** (the lod parity page reads the selection policy where it lives now). Note: item 1 needs it. Its scope is unchanged.
- **CS-276** and **CS-1630** (point clouds, WebGPU and WebGL 2). Note: pnts is decoded by item 6 into the decoded tile, and they draw it. Their pnts parsing, if any, comes from item 6. Needs: item 6, for pnts only.
- **CS-272** (3D Tiles format gaps: implicit tiling, multiple contents, metadata, S2 and cylinder volumes; alpha.1, planned; it builds them in TypeScript streaming code today). A recommendation, not a decision:
  - **Under 10.1's A and 10.6's A: build it in the session only** (recommended). Its tree parts (implicit tiling, subtrees, S2 and cylinder volumes) go in CS-1437's table and the session's visibility tests, which items 3 and 4 build. Its content parts (multiple contents, `3DTILES_metadata`) go in item 6's decode. The engine draws them through CS-36, as today. Its needs gain items 4 and 6. Reasons: 10.6's A builds nothing twice, and CS-272 already waits behind the runtime: it needs CS-554, which needs CS-1662, which needs CS-1649. A TypeScript build would be removed by item 12.
  - **Build it in TypeScript now, as filed.** Only if alpha.1 must draw implicit tilesets before the session's `Stepwise` lands. It costs a second build, and its needs chain (CS-554, then CS-1662) would have to change first.
  - **Both:** TypeScript first, then the session. The most work, for the same reason as the last option.
  - Under 10.6's C (both paths at once, TypeScript kept until both pass), the TypeScript path lives longer, so "both" is more likely to be wanted there. Whether alpha.1 needs implicit tiling before the session lands is the owner's scope call; CS-272 and CS-1651 are both in alpha.1, so the recommended way keeps it there.

### 11.3 What the answers change in other items

Once the owner answers (for the main session, not done here):

- CS-1437's table carries terrain's and transcoded sources' trees too (4.1).
- CS-811's options are for decoders inside the runtime's payload job (5.3).
- CS-1558's decode cache stays the engine's (4.4).
- CS-970's checks sit in the runtime's decoder (5.2).
- Under 10.1's A or C: CS-1779's answer takes a session type beside the job types, CS-1457's section 4.3 takes a stateful handle, and CS-1781 builds that type or item 11 adds it. Under A, CS-1755's section 3.3 changes too.
- CS-554's remaining done-whens (`Jobs.submit` with the want's priority, the budget arbiter) are met through the session.
- CS-555's terrain "on the kit" means the runtime's kit, through item 7.
- CS-322 stays the engine's one budget under 10.2's A, with the session as one client.

## 12. Sources

Outside sources, each read on the date given. Cesium Native's headers were read on its default branch, `main`, through raw.githubusercontent.com; the raw pages carry no line numbers, so this note names members, not lines.

- **S1.** Cesium Native, `TilesetOptions.h`: `maximumScreenSpaceError` (16.0), `maximumSimultaneousTileLoads` (20), `preloadAncestors`, `preloadSiblings`, `loadingDescendantLimit` (20), `forbidHoles`, `enableFrustumCulling`, `enableOcclusionCulling` ("Enable culling of occluded tiles, as reported by the renderer"), `delayRefinementForOcclusion`, `enableFogCulling`, `enforceCulledScreenSpaceError`, `maximumCachedBytes` (512 MiB, which "will never cause tiles that are needed for rendering to be unloaded"), `excluders`, `enableLodTransitionPeriod`, `lodTransitionLength`, `mainThreadLoadingTimeLimit`, `tileCacheUnloadTimeLimit`; no option for load priority or request groups. https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetOptions.h. Read 2026-12-05.
- **S2.** Cesium Native, `Tileset.h`: `updateViewGroup(TilesetViewGroup&, const std::vector<ViewState>& frustums, float deltaTime)`, "should typically be called once per "render frame", but it may be called at different rates for different view groups"; `loadTiles()`, which "Loads the tiles that are currently deemed the most important, across all height queries and TilesetViewGroup instances"; `registerLoadRequester(TileLoadRequester&)`, whose requesters "get to influence which tiles are loaded"; `updateViewGroupOffline`, which "blocks the calling thread until all tiles suitable for the views have been loaded". https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/Tileset.h. Read 2026-12-05.
- **S3.** Cesium Native, `TilesetViewGroup.h` ("Represents a group of views that collectively select tiles from a particular Tileset", a `TileLoadRequester` with `setWeight`, default weight 1.0) and `TileLoadRequester.h` (requesters are "given a fair chance to load tiles in proportion with" their weight; "If one requester's weight is 2.0 and the rest are 1.0, that requester will have twice as many opportunities"). https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TilesetViewGroup.h and https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TileLoadRequester.h. Read 2026-12-05.
- **S4.** Cesium Native, `TileOcclusionRendererProxy.h`: `TileOcclusionState` (`OcclusionUnavailable`, `NotOccluded`, `Occluded`), "An interface for client renderers to use to represent tile bounding volumes that should be occlusion tested", with a pool of proxies. https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/TileOcclusionRendererProxy.h. Read 2026-12-05.
- **S5.** Cesium Native, `ITileExcluder.h`: "An interface that allows tiles to be excluded from loading and rendering". https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/ITileExcluder.h. Read 2026-12-05.
- **S6.** Cesium Native, `IPrepareRendererResources.h`: `prepareInLoadThread` and `prepareInMainThread`, and `ITaskProcessor` with `startTask`. As read by CS-1457's note on 2026-12-04 (`docs/design/cesium-runtime-and-cesium-native.md`, its sources S5 and S9), not read again here. https://github.com/CesiumGS/cesium-native/blob/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/IPrepareRendererResources.h and https://github.com/CesiumGS/cesium-native/tree/main/CesiumAsync/include/CesiumAsync.

Sizes of today's decoders, _checked_ on the files the lockfile pins (`pnpm-lock.yaml`: `draco3d@1.5.7`, `meshoptimizer@1.3.0`, `ktx-parse@2.0.0`), as bytes on disk, uncompressed:

- `draco3d` 1.5.7: `draco_decoder.wasm`, 285,948 bytes, and `draco_decoder_nodejs.js`, 58,763 bytes.
- The Basis transcoder 2.0 vendors (`packages/core/src/io/ThirdParty/`): `basis_transcoder.wasm`, 500,839 bytes, and `basis_transcoder.js`, 62,288 bytes.
- `meshoptimizer` 1.3.0's decoder, `meshopt_decoder.mjs` (its WebAssembly inside the module), 29,019 bytes.
- cesium-runtime's module today, `cesium-runtime/wasm/cesium_runtime.wasm`, 15,716 bytes.

Dyno runs cited:

- `2026-12-04T23-16-15-224Z-mac-apple` (CS-1152, purpose `dev`): 2.0 at `ff3af9fdd6` against 1.147.0, on `terrain-rainier`, `osm-philadelphia`, `google-manhattan`, `nyc-buildings` and `aec-design-site`, each in `cold-orbit` and `paced-orbit`; 84 valid repetitions, none with warnings, at the default quiet bars. Read with `dyno result show --json`, without values.

## 13. Not decided here

- **The relationship with Cesium Native.** Answered: CS-1777 (B), with Native's and the plugins' changes a parallel project (CS-1778). Section 9 only offers.
- **Off-main-thread selection in TypeScript (CS-98, CS-464).** It stands until this design's answer; section 10.7 asks what happens to it, and nothing here closes, drops or edits those items.
- **The styling runtime's packaging (CS-1342).** The session (section 6.2) is one more user of whatever module CS-1342 ships; how the module is split and loaded is CS-1342's.
- **Renderer-agnostic kernels and viewer hooks (CS-1793).** No part of this design writes or needs a kernel.
- **The decoded tile's exact layout and its version (CS-1795).** This note says what selection and decoding need from it, not its fields.
- **Which Draco, Basis and meshopt implementation the runtime uses (CS-811).** Section 5.3 places the decoding; the build path and any crate are CS-811's options, under CS-1792's review.
- **Imagery and terrain protocols (CS-1790, CS-1809).** Section 4.6 places terrain's tree and imagery's selection in the pipeline; the service protocols' stages are CS-1809's.
- **Shared memory.** Detected and never required (`docs/design/job-system.md`, _checked_). Nothing here requires it, and section 6.2's option D leaves it for later.
- **Any handbook change.** None until the owner answers.
