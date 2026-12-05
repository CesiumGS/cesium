# The API's shape checked (CS-432)

**What this holds:** The public surface checked for shape, one departure at a time, each with a proposed fix for the public API review (CS-102). The six checks are from spec section 15.2 (`docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`): synchronous against asynchronous, `AbortSignal` wherever work can be canceled, `dispose` lifetimes, events or subscriptions against polling, units and reference frames named in types, and errors that say what to do. A seventh check is the API review's rule from `docs/design/investigations-2026-11-13.md` ("Candidate abstractions", candidate 2) and `docs/design/layers-engine-renderer-backend.md`: no WebGPU type in a signature that a second renderer would have to honor. Then the same six points in three.js, Babylon.js and MapLibre GL JS, as CS-102 asks. Written 2026-12-05.

**What was read.** `api/surface.txt` and the code at commit `0a57c71f60` on the main line. The signatures come from `node scripts/apiReference.mjs`, which reads the same entry files as `api/surface.txt` with the TypeScript compiler API and leaves out `@internal` members. It lists 1,078 public symbols across 13 entry points (the `@cesium/*` names in `api/surface.txt` repeat the same symbols under each package's name). The counts below come from scans of that output, and each scan's rule is stated with its count. A scan that reads documentation is a heuristic, so its count is a size, not a verdict. Nothing in the code changed.

**What changed since.** The review's points were rechecked after a merge of the main line at `71376fc512`. The scans predate three changes, and the counts don't follow them:

- CS-1775 (merged, after the owner's CS-1846) took `Engine.requestRender` out of the public API; this note named it nowhere. `View.overlays` and `Overlay` are `@deprecated`, to go with CS-1858, and the positions and units counts still include `Overlay`'s fields. `Engine.wake()` stays public, for an application's own work in the engine's ticks.
- CS-1469 (branch `hitld/CS-1469-async-calls-settle`, not merged when this was written) makes every public asynchronous call settle, and builds the owner's CS-1865 ("B: all reject AbortError"): on teardown, every call rejects with an `AbortError`. When it merges, Appendix A's "Docs say how it fails" column changes for the picks, `View.readHdr`, `World.castRays`, `Clamp.whenSettled` and `Tileset3D.queryRays`.
- CS-1861, the owner's answer to CS-1487's view questions, adds `Engine.viewId(view)` and makes a removed or never-added view's `viewBit()` throw, and `Engine.create` throw for `maxViews` above 32. CS-1864 builds it (sections 3 and 6).

**What this is not.** It proposes moves; it makes none. Every move that changes a public name or signature is the review's, with the owner (brief for CS-432, "Not decided here"). Where an earlier owner answer already settles a point, this note names the answer and doesn't ask again.

## The short version

| Check | Today | The departure | Proposed |
| --- | --- | --- | --- |
| Synchronous or asynchronous | 88 public calls return a promise. Readiness takes three shapes: a promise property (5), a `whenX()` method (2) and a `ready()` method (1). One call returns `Promise<T>` or `T` | One question has three answers, and a promise property can't take a signal | Question 2; build items 2 and 5 |
| Canceling | 36 of the 88 take a signal. 52 don't, among them every tileset, terrain and ion load, every pick and `Engine.create`. On teardown every call rejects with an `AbortError`, signal or not (CS-1865) | A caller can't cancel a load that reaches the network | Question 1; build item 1 (with CS-763, CS-1611 and CS-1469's follow-up) |
| Lifetimes | Six verbs end things: `dispose` on 16 types, `destroy` on 15, `remove` on 10 (5 a child's own `remove()`, 5 a container's `remove(child)`), `release` on 3, and `stop` and `delete` in other senses | The owner chose `dispose()` everywhere (CS-976 A). A child's own `remove()` isn't named in CS-978 | Amend CS-978 (amendment 1); the container's `remove(child)` goes to the review with the `removeX` shorthands |
| Events | Five ways to hear a change: an `events` emitter (6 types), `onX(listener)` methods (10), `watch(listener)` (5), a settable callback property that holds one listener (5), and standing queries. Polled flags beside them (`idle`, `settled`) | Five shapes for one idea, and single-listener properties that a second listener overwrites | Question 3; build items 3 and 4 |
| Units and reference frames | Units are in the docs, never in a type. Angles are radians in most of the core and degrees in 10 or more places. Positions are `Vec3`, `Float64Array` or `Mat4`, with the reference frame as a sibling option | `number` doesn't say radians or degrees, and nothing at all names the unit on about 380 public numbers (scan, below) | Questions 4 and 5; build items 6, 7 and 8 |
| Errors | 9 exported error classes; 13 more classes are thrown but not exported. 688 throw sites use a plain `Error`. About 1 in 8 sampled messages says what to do | A caller can't test for most failures by type, and most messages say what happened, not what to do | Evidence for CS-1053 and CS-1045 (amendment 2) |
| WebGPU types in signatures | `World` has 17 public members typed with WebGPU types (`GPUBuffer`, `GPURenderBundle`, `GPUCommandEncoder`). `RenderTarget.acquire` takes a `GPUDevice`. 34 members in the main entry | The main entry isn't renderer-agnostic, which the owner's decision 4 of 2026-11-13 asks for | Amend CS-107 (amendment 3) |

## 1. Synchronous against asynchronous

**What's consistent.** Work that waits on the network, a worker or a readback returns a promise; work that doesn't is synchronous. No call names itself `…Async`, and none needs to, because none has a synchronous twin. Async factories are static (`Engine.create`, `Viewer.create`, `VectorLayer.create`, `GpuDevice.create`) or `fromX` (`QuantizedMeshTerrain.fromUrl`, `BingImagery.fromIon`, `CustomShader.fromSlang`). Appendix A lists all 88 calls.

**Departures.**

1. **Readiness has three shapes.** A promise property: `Engine.pipelinesReady`, `ContentSource.ready`, `SourceContent.ready`, `Viewer.ready`, `Viewer.skyPackReady` (and `Viewer.frameData`, a promise of a value). A `whenX()` method: `Engine.whenReady(view, options?)`, whose options take a `signal` and a `timeoutMs` (`WhenReadyOptions`, `packages/core/src/scene/engineReady.ts`), and `Clamp.whenSettled()`, which takes none. A `ready()` method: `FrameCatalog.ready(name, precision, options?)`, whose options take a `signal`. The owner's decision 7 of 2026-11-13 adds a fourth name, `view.converged(options)` (`docs/design/investigations-2026-11-13.md`, "Decisions"), and CS-136 (planned, "`converged()`, replacing `whenReady`") builds it. A promise property is made once, so it can't take a signal or a precision, and it can't be waited for again after the thing it waits for goes back to not ready (`Clamp.settled` can turn false again, by its own docs). A method can. `Engine.pipelinesReady` is the owner's answer to CS-1717 ("Expose an 'every pipeline made' promise beside Engine.create", A, 2026-12-02); CS-1719 built it and chose a promise property over a `whenPipelinesReady()` method, after `ContentSource.ready`'s shape. Its getter returns a new promise when the render context is made again (after a lost device), which is how it answers the made-once limit.
2. **Polled flags beside the promises.** `Tileset3D.idle`, `FrameStats.idle`, `Clamp.settled`, `TilesetStats.loading`. `Clamp` has both `settled` and `whenSettled()`, which is the pattern worth copying: a flag to read in a tick, and a method to wait. `Tileset3D.idle` has no method to wait on, so a page polls it; its events (`TilesetEvents`) say when a request starts, not when the tileset settles.
3. **`RayBackend.answer` returns `Promise<RayAnswer[][]> | RayAnswer[][]`.** An application supplies the backend (the owner's decision 5 of 2026-11-13), and the engine handles either. The union is a contract every caller of the interface has to branch on. Either always a promise, or a documented synchronous fast path with its own name.
4. **Promise inputs.** `GlobeOptions.imagery` and `.lights`, and `ViewerOptions.cityLights`, take a provider or a promise of one, so the surface's tiles load while the imagery's metadata does. MapLibre does something similar: its `transformRequest` callback may return a promise (below). It's fine if every such option says what a rejected promise does. Today `GlobeOptions.imagery` says what a pending one does and not what a rejected one does.
5. **Four ways to load a tileset.** `Engine.loadTileset`, `Engine.addTileset`, `Tileset3D.load` and `Viewer.addTileset`. Which ones stay is a naming question for the review (CS-433's lists); none of them takes a signal (section 2).

## 2. Canceling

**The rule today.** Calls that went through the content-source seam, the data providers, bulk work and the frames loaders take a signal, mostly in an options type (`OpenOptions`, `DataReadOptions`, `BulkOptions`, `FrameDataLoadOptions`, `EngineeringFrameLoadOptions`, `MeasureOptions`, `WhenReadyOptions`). The lifetime design states the rule for the engine: "a call in flight when its container ends rejects with an `AbortError`", and "one signal tree follows containment: the engine's signal (CS-763's, when given) is the root, and each load or job takes a child of its container's signal" (`docs/design/lifetime-and-boundary.md`, "The design", rule 1).

**Teardown has no exception.** The owner's CS-1865 ("B: all reject AbortError", 2026-12-05) took away the one the picks had: on teardown, every call rejects with an `AbortError`. `View.pick`, `pickPosition` and `pickPoint` reject when their view is removed, their world destroyed or the engine destroyed; `World.castRays` rejects when its world is destroyed; `Clamp.whenSettled` rejects when its clamp is removed, and when called after `remove()`. CS-1469 builds it (on its branch, not merged when this was written), and its item records that this amends CS-1607's picking design. The design notes still state the old exception: the lifetime design's rule 1 and `docs/design/pick-query-service.md` say a pick whose container ends resolves with a reason, and CS-1469's branch changes neither (amendment 4). CS-1540 A ("only the caller's own signal rejects") now covers only a pick that doesn't end in a teardown: one that finds nothing, runs on a disabled view, or fails with a report still resolves to undefined. So the signal this section asks about is the caller's own cancel, not the engine's end.

**Departures.** 52 of the 88 promise-returning calls take no signal (Appendix A). By what they do:

| What it does | Calls with no signal | Covered by |
| --- | --- | --- |
| Loads from the network | `Engine.loadTileset`, `Engine.addTileset`, `Engine.addTerrain`, `Engine.setSkyPack`, `Tileset3D.load`, `QuantizedMeshTerrain.fromUrl`, `VectorLayer.create`, `resolveITwinIModel`, `collectFullDetailContents`, `resolveIonAsset`, `BingImagery.fromIon`, `IonTmsImagery.fromIon`, `gridSource`, `loadGrids`, `loadProj`, `georeferenceTileset`, `FrameCatalog.tree`, `Viewer.addTileset`, `Viewer.setGlobe`, `Viewer.setSkyPack`, and `readWithProgress` (a response already fetched, so its `fetch`'s signal cancels it) | Nothing yet: build item 1 |
| Creates an engine or device | `Engine.create`, `Viewer.create`, `GpuDevice.create` | CS-763 for `Engine.create` only (the owner's CS-711 A left `ViewerOptions` out) |
| Compiles | `Engine.compileShader`, `CustomShader.fromSlang` | Build item 1 |
| Waits | `Clamp.whenSettled`, `Viewer.suspendPresentationUntil` | Build items 1 and 2 |
| Picks and reads back | `View.pick`, `View.pickPosition`, `View.pickPoint`, `View.readHdr`, `OffscreenTarget.read`, `Viewer.pick`, `PickView.pick`, `PickView.pickPosition`, `pickDesign` | CS-1611 for picks ("Signal and cancel across a worker") |
| Queries | `Engine.sampleHeightMostDetailed` (it loads tiles to the leaves), `World.castRays`, `Tileset3D.queryRays`, `EmbeddingTable.search`, `ClientSnapService.snap`, `SectionClient.run`, `SectionRunner.run`, `RayBackend.answer` | Build item 1 |
| Local and short | `SlangCache.get`, `SlangCache.put`, `FileDataProvider.pathOf`, `SourceKinds.kind`, `SourceKinds.pick`, `Credential.renew`, `checkResolver` | None needed, if question 1 says so |

**Loads in flight at a destroy.** CS-1469 leaves one gap open: a load whose request is in flight when the engine is destroyed (`loadTileset`, `addTileset`, `addTerrain`, `open`) settles by the request's own limits, with a timeout error rather than an `AbortError`. Its item says a follow-up "would thread the engine's end into those requests"; no item for it is filed yet. That is the engine's signal reaching those loads, which is half of build item 1, so the main session files one item for both. CS-1866 (the same contract audited for `@cesium/ui`, `@cesium/measure` and `@cesium/ion`) and CS-1867 (`Engine.create` destroys its device when a startup compile fails) are CS-1469's other follow-ups, and neither adds a signal.

**Progress.** 16 of the 88 report progress, in two shapes: an `onProgress` callback in the options (most), and `FrameCatalog.events`' `progress` event. None of the tileset, terrain or ion loads reports it. That is a smaller point than canceling, and question 1's rule can carry it ("a call that takes a signal and may run long also takes `onProgress`").

**The cost of a signal** is an option on each call and a child signal per load. The engine already makes those children on CS-88's path (`docs/design/lifetime-and-boundary.md`, Appendix A, rule 1). Its run time cost: can't tell, and not worth a Dyno run, since a signal check is one branch per await.

## 3. Lifetimes

**Settled.** The owner chose `dispose()` everywhere, with `[Symbol.dispose]` on every disposable (CS-976 A), built by CS-978 after CS-1511. The lifetime design (`docs/design/lifetime-and-boundary.md`) gives the tree: a container's `dispose()` ends its children newest first, and a child's own `dispose()` takes it out of its container. Today `Symbol.dispose` is on `GpuDevice`, a glTF model's resource (`packages/core/src/scene/gltfModel.ts`) and the Viewer's presentation hold, with a shim for Safari (`packages/core/src/core/disposeShim.ts`).

**What the scan found** (members named `dispose`, `destroy`, `remove`, `release`, `stop`, `delete` on public classes and interfaces):

| Verb | Types | Sense |
| --- | --- | --- |
| `dispose` | 16 | End of life: controllers, `ViewLink`, render features, `StandingQuery`, `EngineErrors`, the widgets' handles, `SectionClient`, the caps |
| `destroy` | 15 | End of life: `Engine`, `World`, `Tileset3D`, `Globe`, `GlobeImagery`, `CanvasTarget`, `OffscreenTarget`, `ModelPool`, `PointSource`, `VectorLayer`, `ContentSource`, `SourceContent`, `SourceRuntime`, `Viewer`, `GpuDevice` |
| `remove()` | 5 | A child's own end of life, taking itself out of its container: `SceneItem`, `Clamp`, `ModelPlacement`, `TerrainRegion`, `ContentItem` |
| `remove(child)` | 5 | Not the container's own end: a container takes a child or a row out of itself. `Viewer.remove(content)`, `BudgetArbiter.remove(client)`, `CapScheduler.remove(item)`, `RowSink.remove(key)`, `RenderFeatureMaterials.remove(material)` |
| `release` | 3 | Counted use: `ModelResource`, `BudgetClient`, `PjInfo` |
| `stop` | 5 | Not an end of life: `Engine.stop` stops the loop, `Recordable.stop` stops a recording, and `OemSegment.stop` and `Interval.stop` are instants |
| `delete` | 2 | Not an end of life: `MemoryDataProvider.delete` and `WriteCapabilities.delete` delete data |

**Departures.**

1. **A child's own `remove()` ends a lifetime too.** Under the lifetime design's rule 1, a child's `dispose()` is what takes it out of its container, so `SceneItem.remove()`, `Clamp.remove()`, `ModelPlacement.remove()`, `TerrainRegion.remove()` and `ContentItem.remove()` are the same act as `dispose()`. CS-978's done-when names `destroy()` only. Amendment 1 adds a note to CS-978; whether these five become `dispose()` is the same owner answer (CS-976 A), not a new one.
2. **A container's `remove(child)` and `Engine.removeX(x)` beside the child's own end.** `Engine.removeTileset`'s docs say "calling `destroy` alone is enough". The lifetime design already makes `removeWorld` "unlink, then dispose" (CS-1511). The five `remove(child)` methods above are the same kind of call: a container's shorthand for ending, or unlinking, one of its children, while the container lives on. They aren't amendment 1's: `Viewer.remove(content)` doesn't become `Viewer.dispose(content)`, which would collide with the `Viewer`'s own end (`destroy()` today, `dispose()` under CS-976 A). The review decides whether the `removeX` and `remove(child)` methods stay as shorthands, and whether each ends its child or only unlinks it.
3. **`release()` is counted use, and stays.** The lifetime design's rule 4 says a user's `dispose()` releases its use. `ModelResource.release()` and `BudgetClient.release()` are that release, named for what it does. Keep them, or give the user's handle `dispose()` that releases: a naming call for CS-978.
4. **`View` has no end of its own** (only `Engine.removeView`). CS-1511 covers it ("Engine, World and View end their children through `dispose()`"). Use after that end is getting its rule: under the owner's CS-1861, a removed or never-added view's `viewBit()` throws, and `Engine.viewId(view)` names a view (CS-1864 builds both).
5. **Subscriptions end by a returned function.** Every `on`, `onX` and `watch` returns `() => void`. That's an end of life with no name, and it can't join the signal tree. Build item 4.

The classes with no end at all (58) were checked for timers, GPU objects and listener sets. None holds a timer or a GPU object directly. `CustomShader`, `EditLayer` and `PostStage` hold listener sets, which their listeners' unsubscribe functions empty.

## 4. Events and subscriptions against polling

**Five shapes today.**

| Shape | Where | Unsubscribe |
| --- | --- | --- |
| An `events` emitter, `events.on(name, listener)` | `Tileset3D`, `Viewer`, `FrameCatalog`, `FramesResolver`, `Clock`, `GpuDevice` | Returns a function |
| An `onX(listener)` method | `Engine.onError`, `.onTick`, `.onAfterTick`; `CustomShader.onChange`; `Tileset3D.onHeightsChanged`; `QueryHost.onTick`; `EditLayer.onChange`; `CurvilinearFrame.onChange`; `SwitchFrame.onChange`; `CapEngine.onAfterTick` | Returns a function |
| A `watch(listener)` method | `CanvasTarget`, `SceneClock`, `Camera`, `FramesResolver`, `Clock` | Returns a function |
| A settable callback property (one listener) | `InspectController.onChange`, `Viewer.onOrbitChange`, `Viewer.onPresentationChange`, `BrepCaps.onChange`, `MeshCaps.onChange` | Set it to `undefined` |
| A standing query, `standing(query, listener)` | `SpatialQueries`, `RenderFeatureRays` | `StandingQuery.dispose()` |

`Clock` and `FramesResolver` each have two of them (`events` and `watch`). `Engine.onError(listener)` is documented as "shorthand for `engine.errors.on(listener)`". Option callbacks that report progress (`onProgress`) or shape a request (`FetchProviderOptions.onRequest`) are inputs, not subscriptions, and aren't counted.

**Departures.**

1. **One idea, five shapes.** A page learns each type's way to listen. The emitter is the most general (typed names, one `on`, `has`), and it's what `Viewer.events` made public (`docs/design/layers-engine-renderer-backend.md`, "Widgets").
2. **Single-listener properties.** A second listener overwrites the first, silently. Two widgets on one `Viewer` can't both hear `onOrbitChange`.
3. **Polling where an event is missing.** `Tileset3D.idle` and `FrameStats.idle` have no change event, so a page that waits for a settled scene polls in `onAfterTick`. (`Engine.wake()` is public for that kind of work: CS-1775 kept it, by the owner's CS-1846, for an application's own work in the engine's ticks, since the render-on-demand loop sleeps once nothing changes.) The owner's decision 7 of 2026-11-13 (refinement, `view.converged`) is the answer proposed for views (the concept is marked "proposed, to confirm"); a tileset's own settled event is a smaller step on the way.
4. **Listeners don't join the signal tree.** The DOM's `addEventListener` takes `{ signal }` and removes the listener when the signal aborts (MDN, `EventTarget.addEventListener`, below). The engine's `on` takes no options, so a component that ends must keep every unsubscribe function. With a `signal` option, a listener ends with its container's signal, as the lifetime design's rule 1 has loads do.

## 5. Units and reference frames named in types

**Units.** No public type carries a unit; every quantity is `number`, with its unit in the docs. That matches all three libraries compared below. The engine's default is radians, meters and seconds, but it's stated per member, not once.

A scan of the 769 public numeric properties found 73 whose name ends in a unit (`…Meters`, `…Seconds`, `…Ms`, `…Px` and the like) and 187 more whose own docs name one. The rest, about 509, name no unit in the member's own docs. About 130 of those are counts, indices, masks, bits or revisions, which need none. Of the other 380 or so, many state their unit once on the interface (`Cartographic`: "Geodetic coordinates in radians and meters") or on the first field of a group (`ClampOptions.longitude`: "radians"), which a per-member scan misses. Some state none anywhere: `GlobeController.heading`, `.pitch` and `.range`, `OrbitOptions.heading`, `.pitch` and `.range`, and `time`'s `Clock.time` (milliseconds, which only `Clock.seconds`' "`time / 1000`" implies). (`Camera.near` and `Camera.far` both say meters. `Instant.tt` states its unit on the class: "TT seconds past J2000". `View.ambientOcclusionRadius` says meters since CS-1775 gave the view's settings documented accessors; the counts here are from `0a57c71f60`, before it.) Of the 310 numeric parameters, 12 carry a unit in their name; the rest rely on the function's docs.

**Departures.**

1. **Radians and degrees, both as `number`.** The core is radians: `Cartographic`, `ClampOptions`, `Camera.fov`, `Engine.sampleHeightMostDetailed`'s positions. Degrees appear in at least ten places: `TerrainRegionPosition`, `TerrainRegionRectangle`, `GlobeTerrain.addRegion`, `Tileset3D.terrainClipped`, `PointSource.update`'s heading, `StyleField`'s `${heading}`, `FeatureBatch.crs` ("EPSG:4979" in degrees), `Viewer.zoomTo` and `Viewer.setSun`, `frames`' `AreaOfInterest` and `CoordinateRequest.areaOfInterest`, and `crs`' areas of use. Most of those follow an outside format (EPSG:4979, PROJ, a feed's course), which is a good reason; but a page that passes a `Cartographic`'s longitude to `addRegion` is off by a factor of 57 with no error.
2. **Time bases.** Five, all `number` or a class: `performance.now()` milliseconds (`Tileset3D.createdAt`, `EngineError.first`, `Engine.onTick`'s `now`), scene seconds (`Clock.rate`: "scene seconds per real second"), `Instant` (TT), ticks (`FrameStats.tick`), and names with `PerFrame` in them (`TilesetOptions.uploadsPerFrame`, `Engine.maximumUploadBytesPerFrame`, `Engine.treeBuildMsPerFrame`). The wording rule (`AGENTS.md`, "Wording") says tick, not frame; code names keep their names until a rename, which is the review's.
3. **Reference frames are a sibling option, not part of a type.** Positions are `Vec3` (63 parameters), `Float64Array` (48) or `Mat4` (23). The reference frame is an option beside them (`CastOptions.anchor`: "the anchor whose coordinates the rays are in"), the docs ("Earth-fixed position … the body anchor's coordinates", `View.pickPosition`), or a convention. The camera chain's check (CS-431) found where a layer names a frame it shouldn't; this check found that the type never says which frame a position is in. Picks are already moving to plain values with handles (CS-1611).

**What a type could carry, and what it costs.** A branded type (`number & { unit: "radians" }`) costs nothing at run time and turns a mix-up into a compile error, but every literal needs a cast or a constructor, which is noisy for pages. A named field (`longitudeDegrees`) costs nothing and reads plainly. A tagged position (`{ frame, xyz }`) costs an object per position at the boundary. The owner already chose types for units inside the styling IR (CS-1139 A); that answer covers the IR, not the public TypeScript surface. Questions 4 and 5.

## 6. Errors that say what to do

**Today.** Exported error classes: `FrameUnavailableError` (with `frame` and `reason`), `PostStageError`, `TilesetBodyError`, `TerrainRegionError`, `DataResourceError` (with `status`), `CapacityError` (with `pool`), `PiecewiseJumpError`, `TwoVectorDegenerateError` and `GeoreferenceError`. Asynchronous failures that nobody awaits go to `Engine.errors` (`EngineError`: `kind`, `message`, `notice`, `count`).

**Departures.**

1. **Thrown but not exported.** `NoRendererError`, `FetchError`, `ContentLimitError`, `CompositeFormatError`, `SkyPackError`, `SkyPackOutOfDateError`, `ViewerInputError`, `WorkerHangError`, `TransformParseError`, `BrepReadError`, `NotRigidError` and `copyIn.ts`'s `Refused` aren't exported anywhere, and `NonAffineRouteError` only from `@cesium/core/internal`. A caller can't test for them with `instanceof`. CS-1053 asks for exactly this ("every class a public call can throw is exported"); this list is its evidence, rechecked today.
2. **Plain errors.** Across the packages' sources, 688 sites throw a plain `Error`, 261 a `RangeError` and 119 a `TypeError` (a count of `throw new X(` lines, tests left out). A typed error is the exception.
3. **Messages say what happened.** A sample of the 175 single-line messages thrown in `core/src/scene`, `core/src/streaming`, `frames`, `crs` and `ui` found 21 with a word that points to an action (use, call, pass, set, add, first, before, must and the like). Most name the call and the condition: "setDrawRoute: the draw was removed", "PROJ could not create the CRS". That's a good start (they name the call), but few say what to do next. The rule belongs to CS-1053 ("what a typed error carries (a stable `code`, and what to do)").
4. **Three channels.** A thrown error, a rejected promise, and `Engine.errors`. CS-1045 asks to say in one place which failures go where. CS-1469 states the rule for one of them ("Every asynchronous call settles", in `Engine`'s documentation, on its branch): a call resolves, or rejects, and on teardown rejects with an `AbortError` (CS-1865).
5. **New throws on the way.** Under the owner's CS-1861, a removed or never-added view's `viewBit()` throws, and `Engine.create` throws for `maxViews` above 32 (CS-1864 builds both). They are more cases for CS-1053's rule: which class each throws, and whether its message says what to do (use a view that's in the engine; stay at 32 views until CS-1862's design).

No new item: amendment 2 adds this section's lists to CS-1053 and CS-1045 as notes.

## 7. WebGPU types in signatures

**The rule** (`docs/design/investigations-2026-11-13.md`, candidate 2): no WebGPU type in a signature that a second renderer would have to honor; `GpuDevice` stays for hosts that share a device. The owner's decision 4 of 2026-11-13 moved `GpuDevice`, `Capabilities` and `LimitsTier` to an advanced entry so that "the main API stays renderer-agnostic". The `gpu` entry exists today with 4 symbols.

**What the scan found** (any member, parameter, return or type alias whose text names `GPU…`, `GpuDevice` or WGSL): 39, of which 5 are in the `gpu` entry, where they belong. The 34 in the main entry:

| Where | Members | Honored by a second renderer? |
| --- | --- | --- |
| `World` (17) | `recordBuffer`, `transformBuffer`, `instanceBuffer`, `itemBuffer`, `materialBuffer`, `clipBuffer`, `vertexBufferOf`, `prepareFrame`, `shadowBundle`, `heightBundle`, `prepassBundle`, `depthBundle`, `encodeCull`, `encodeTranslucent`, `drawSplats`, `setImageryArray`, `addFrameCompute` | Yes: `World` is the scene every renderer draws. These are the renderer's internals on a public class (`packages/core/src/scene/World.ts:325` and on) |
| `RenderTarget`, `CanvasTarget`, `OffscreenTarget` (6) | `acquire(device: GPUDevice, format: GPUTextureFormat): GPUTextureView`, `texture: GPUTexture` | Yes: a host may implement `RenderTarget` |
| Post stages and glare (8) | `ChainIo.device`, `ChainIo.passWrites`, `GlareIo.sources`, `GlareKernelHandle.view` and `.sampler`, `ResolveView`, `TextureBinding.view` and `.sampler` | The post-stage and render-feature seams are renderer-side by design; whether they sit in the main entry or an advanced one is the review's |
| Shaders (3) | `CustomShaderOptions.wgsl`, `CompiledSlangEntry.wgsl`, `slangPostShader(name, wgsl, layout)` | Yes, and settled: WGSL is the engine's input (CS-1458 A), validated, and naga translates it on WebGL 2 (CS-1460 A) |

**Departures.**

1. **`World`'s renderer internals are public.** 17 members, none marked `@internal`. The split's second pass made a class's shared state live in context objects (`WorldRaster`, `WorldScene`), and these fields are what's left. They're the clearest breach: every renderer would have to supply a `GPURenderBundle` from `World.shadowBundle()`. CS-107 ("Internals out of the main entry") already plans to take them out, and the existing test names it (`GPU_REACHED` in `test/importBoundary.test.ts`: "World's GPU internals leave the main entry with CS-107"). It needs no owner answer beyond decision 4, but it removes public members, so the review lists it. Amendment 3 adds this list to CS-107.
2. **`RenderTarget` is a WebGPU interface.** A host's own target implements `acquire(device, format)`. Under a second renderer it would need another method. The review decides whether `RenderTarget` becomes opaque (made only by the engine's factories) or moves to the `gpu` entry with a renderer-neutral handle in the main one.
3. **The test holds half the line.** `test/importBoundary.test.ts` ("the main API's published declarations name no GPU type, but for the named exceptions") walks the published declarations and fails when they reach a type of the engine's own GPU layer (`GpuDevice`, its limits). It doesn't look for WebGPU's own types (`GPUBuffer`, `GPUTextureView`), which is how the 34 members above pass. Widening it to those, with today's members listed as known until CS-107 removes them, belongs with CS-107, whose done-when already says "the import-boundary test enforces this" (amendment 3).

The shader rows are no breach. The rule's own example ("`CustomShader.wgsl` becomes one input form among several") predates the owner's CS-1458 and CS-1460 answers, which keep WGSL as the input and translate it inside the engine. This note follows the later answers.

## 8. Compared with three.js, Babylon.js and MapLibre GL JS

Read on 2026-12-05 from each project's source on its default branch (three.js `dev`, Babylon.js `master`, MapLibre GL JS `main`), with the paths given, plus the pages named. Where a point couldn't be confirmed from a page, the cell says so.

| Point | three.js | Babylon.js | MapLibre GL JS | 2.0 today |
| --- | --- | --- | --- | --- |
| Async | Both: `Loader.load(url, onLoad, onProgress, onError)` and `Loader.loadAsync(url, onProgress)`; the WebGPU renderer has `init()` and `compileAsync()` (its `renderAsync()` is deprecated) (`src/loaders/Loader.js`, `src/renderers/common/Renderer.js`) | Promise functions `ImportMeshAsync`, `LoadAssetContainerAsync`, `AppendSceneAsync`, `LoadSceneAsync`; the callback form `SceneLoader.ImportMesh` is deprecated (`packages/dev/core/src/Loading/sceneLoader.ts`) | Mostly promises: `map.loadImage(url)`; `map.once(type)` with no listener returns a promise; `transformRequest` may return a promise (`src/ui/map.ts`, `src/util/evented.ts`, `src/util/request_manager.ts`) | Promises only; promise inputs on a few options |
| Canceling | No `AbortSignal` parameter. Loaders have `abort()`; `FileLoader` aborts an internal controller and passes `AbortSignal.any([...])` to `fetch`; `LoadingManager.abort()` covers the loaders that observe it (`src/loaders/FileLoader.js`, `src/loaders/LoadingManager.js`) | No `AbortSignal` in `sceneLoader.ts`. File requests return an `IFileRequest` with `abort()` (`packages/dev/core/src/Misc/fileRequest.ts`) | `addProtocol(name, (params, abortController) => Promise)` hands the loader an `AbortController`; internal `makeRequest` passes its signal to `fetch` (`src/source/protocol_crud.ts`, `src/util/ajax.ts`) | `signal` options on 36 of 88 calls |
| Lifetimes | Explicit `dispose()`. GPU objects "are not released automatically. Instead, the application has to use a special API"; removing a mesh doesn't dispose its geometry or material (the manual's "How to dispose of Objects", below) | Explicit `dispose()`; `AbstractMesh.dispose(doNotRecurse?, disposeMaterialAndTextures = false)` leaves materials and textures by default (`packages/dev/core/src/Meshes/abstractMesh.pure.ts`) | `map.remove()`: "Afterwards, you must not call any other methods on the map"; it loses the WebGL context (`src/ui/map.ts`) | Six verbs; `dispose()` chosen (CS-976 A) |
| Events | `EventDispatcher.addEventListener(type, listener)` returns nothing; `removeEventListener` unsubscribes (`src/core/EventDispatcher.js`) | `Observable`s named `onXObservable`; `add` returns an `Observer`; `remove(observer)`, `observer.remove()`, `addOnce` (`packages/dev/core/src/Misc/observable.pure.ts`; the documentation's "Observables" page, below) | `Evented.on(type, listener)` returns a `Subscription` with `unsubscribe()`; also `off` and `once` (`src/util/evented.ts`) | Five shapes; most return an unsubscribe function |
| Units | Plain `number`, units in docs: `Euler` angles in radians, `PerspectiveCamera.fov` in degrees (`src/math/Euler.js`, `src/cameras/PerspectiveCamera.js`) | Plain `number`: `Camera.fov` in radians. Left-handed unless `Scene.useRightHandedSystem` (`packages/dev/core/src/Cameras/camera.pure.ts`, `packages/dev/core/src/scene.pure.ts`) | Plain `number`; the type names the frame (`LngLat` in degrees, `MercatorCoordinate` in units of the projected world's width, altitude in meters); bearing and pitch in degrees (`src/geo/lng_lat.ts`, `src/geo/mercator_coordinate.ts`, `src/ui/map.ts`) | Plain `number`; radians in most of the core, degrees in ten or more places; frames in options |
| Errors | Loader `onError` callbacks; `FileLoader` throws `HttpError`; some messages say what to do (".render() called before the backend is initialized. Use \"await renderer.init();\""); device loss to `renderer.onDeviceLost` (`src/renderers/common/Renderer.js`) | Async loaders reject with `RuntimeError(message, ErrorCodes.SceneLoaderError, innerError)`, a numeric code (`packages/dev/core/src/Misc/error.ts`). Whether messages say what to do: not confirmed | Bad arguments throw, some saying what to pass (`src/geo/lng_lat.ts`); runtime problems fire an `'error'` event, printed with `console.error` if nobody listens (`src/util/evented.ts`) | Mostly plain `Error`; 9 classes exported; `Engine.errors` for unawaited failures |

The three repositories' raw files were read at `https://raw.githubusercontent.com/mrdoob/three.js/dev/`, `https://raw.githubusercontent.com/BabylonJS/Babylon.js/master/` and `https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/`, followed by the paths above. The DOM's listener option was read at `https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener` (its `signal` option: "The listener will be removed" when the signal aborts), and `AbortSignal.any()` at `https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static`, both on 2026-12-05. The three.js manual's "How to dispose of Objects" is at `https://threejs.org/manual/#en/how-to-dispose-of-objects`; its text was read from the source of that page, `https://raw.githubusercontent.com/mrdoob/three.js/dev/manual/pages/how-to-dispose-of-objects.html`, on 2026-12-05. Babylon.js's "Observables" page was read at `https://doc.babylonjs.com/features/featuresDeepDive/events/observables` on 2026-12-05.

**What to take from them.**

- **Canceling: 2.0 is already ahead,** and the web platform's own shape (`signal` in options, as `fetch` and `addEventListener` take it) is the better model than three.js's `abort()` methods or Babylon's request objects. Finish it (question 1).
- **Lifetimes: all three are explicit,** and three.js's manual says why: GPU memory isn't collected. 2.0's lifetime design goes further (containment). Nothing to copy.
- **Events: MapLibre's returned `Subscription` is the closest to 2.0's returned function.** Babylon's `Observable` per event is typed and discoverable, but it is one more object per event. The emitter 2.0 already has is between the two (question 3).
- **Units: none of the three puts a unit in a type.** MapLibre puts the frame in the type name (`LngLat`, `MercatorCoordinate`), which is the cheap step questions 4 and 5 recommend.
- **Errors: Babylon's numeric `errorCode` and three.js's prescriptive messages** are the two halves of CS-1053's "a stable `code`, and what to do".

## Questions for the owner

Each is a decision for the review (CS-102); none is settled here. Each says what it costs in public symbols, from the counts at `0a57c71f60`.

1. **Which async calls take the caller's own signal?** Teardown isn't asked: on teardown every call rejects with an `AbortError`, picks included (the owner's CS-1865, built by CS-1469), whatever this answer is. A: every public call that loads, compiles, waits, picks, reads back or queries (all but the "local and short" row of section 2); a call that may run long also takes `onProgress`. B: only calls that reach the network. C: as today, call by call. **Recommended: A.** It matches the lifetime design's signal tree, and it's what `fetch` does. Within it, an aborted caller's signal rejects a pick with the signal's reason, and a pick that finds nothing still resolves to undefined (CS-1540 A). _Cost:_ A gives 45 calls an optional `signal` (the 52 with none, less section 2's 7 local and short ones), and `onProgress` to the tileset, terrain and ion loads; both are additions, so nothing breaks. B gives 21 calls a signal (section 2's network row). C changes nothing.
2. **One shape for readiness?** Two earlier answers bear on it. `Engine.pipelinesReady` is the owner's CS-1717 A ("Expose an 'every pipeline made' promise beside Engine.create", 2026-12-02), and CS-1719 built it as a promise property, having weighed a `whenPipelinesReady()` method. And `Engine.whenReady` is already planned to go: CS-136 builds `converged()`, replacing it (decision 7 of 2026-11-13). A: a method, `whenX(options?)`, that takes a signal and can be called again; a polled flag beside it where a tick needs one (as `Clamp` has). Promise properties become methods. For `Engine.pipelinesReady` that keeps CS-1717 A's promise but changes the shape CS-1719 chose two days before this note, so A reopens that shape and the owner may keep it out. B: keep promise properties for one-shot startup readiness (`Viewer.ready`, `Engine.pipelinesReady`, as CS-1719 built it) and methods for the rest. **Recommended: A** for the readiness that no answer has shaped, with `view.converged(options)` (CS-136) as the model; whether `Engine.pipelinesReady` follows is the owner's call against CS-1717 A, and the recommendation doesn't presume it. _Cost:_ A renames 5 promise properties into methods (`Engine.pipelinesReady`, `ContentSource.ready`, `SourceContent.ready`, `Viewer.ready`, `Viewer.skyPackReady`; 4 if `pipelinesReady` stays), and gives `Clamp.whenSettled` options (an addition). B changes at most 2 (`ContentSource.ready` and `SourceContent.ready`, if the review counts them as not startup readiness), and makes the same addition. Either way `Engine.whenReady` goes with CS-136, not with this question.
3. **One way to listen?** A: the `events` emitter on every type that has events, its `on` taking `{ signal }`; `onX` and `watch` methods go, and so do single-listener properties. B: typed `onX(listener, options?)` methods everywhere; the emitter stays internal. C: Babylon-style observables, one per event. **Recommended: A.** It's the shape six types already use, and `Viewer.events` is public. _Cost:_ A removes or moves 20 members (10 `onX` methods, 5 `watch`, 5 single-listener properties) onto emitters, and gives the 6 emitters' `on` an option (an addition). B removes the 6 public `events` emitters and the 5 `watch` methods, and turns the 5 properties into methods: 16. C replaces all 26 listening members (the 6 emitters, 10 `onX`, 5 `watch`, 5 properties) with observables.
4. **How do angles say their unit?** A: radians, meters and seconds are the stated default, said once in the API reference; every departure carries its unit in its name (`longitudeDegrees`, `headingDegrees`). B: branded types for angles (`Radians`, `Degrees`), with constructors. C: degrees for every geodetic input, as MapLibre and 1.x's `fromDegrees` helpers do. **Recommended: A.** It costs nothing at run time, needs no casts, and only the degree-taking names change. _Cost:_ A renames the degree-taking members, at least 10 places (section 5), some of them fields of outside formats that keep their names. B changes the type of every public angle, in radians or degrees, which no scan here counted (more than the 10 degree places, and the core's radian inputs besides). C changes the radian geodetic inputs to degrees (`Cartographic`, `ClampOptions`, `sampleHeightMostDetailed`'s positions and others; not counted), which changes their values without changing their types.
5. **Does a position's type name its reference frame?** A: no; every position parameter's docs name the frame or the option that gives it, and a test checks the docs. B: tagged positions (`{ frame, xyz }`) at public boundaries, as CS-1611 does for picks. C: phantom types over `Vec3`. **Recommended: A now, B where CS-1611 already goes.** A tagged position on every call costs an object each time, and the frames are already explicit options. _Cost:_ A changes no signature, only docs on the 134 position parameters (63 `Vec3`, 48 `Float64Array`, 23 `Mat4`) and a test. B changes the signatures of those 134 at public boundaries, less those CS-1611 already moves. C changes the types of the 63 `Vec3` parameters at least, with no run time cost but a cast or a constructor at each call.

## Build items for the main session to file

Each needs CS-102 (the review's answer) unless it says otherwise. Project: CS-437 (the public API reviews) for the review's rulings; the builds under the milestone the review places them in.

| # | Kind | Title | Needs |
| --- | --- | --- | --- |
| 1 | work | Every public call that loads, compiles, waits, picks or queries takes a `signal` (the 45 calls with none in `docs/design/api-shape.md`, Appendix A, less section 2's local and short ones), and the engine's end reaches the loads in flight at a destroy | CS-102, CS-763, CS-1511, CS-1469 |
| 2 | work | Readiness has one shape: `whenX(options)` methods replace the promise properties the review names (amends CS-136, or merges into it; not a second `whenReady` replacement) | CS-102, CS-136 |
| 3 | work | Single-listener callback properties become subscriptions (`Viewer.onOrbitChange`, `.onPresentationChange`, `InspectController.onChange`, the caps' `onChange`) | CS-102 |
| 4 | work | One way to listen: the `events` emitter, whose `on` takes `{ signal }`; `onX` and `watch` go | CS-102, CS-1511 |
| 5 | work | `RayBackend.answer` returns one shape, not `Promise<T>` or `T` | CS-102 |
| 6 | work | Angles that aren't radians say so in their names | CS-102 |
| 7 | work | Names with `PerFrame` are renamed per tick (`uploadsPerFrame`, `maximumUploadBytesPerFrame`, `treeBuildMsPerFrame`) | CS-102 |
| 8 | work | Every public number states its unit, or its interface does, with a test that names any that doesn't | the answer to question 4 (docs and a test only) |

Notes on the rows:

- **Build item 1** builds no pick that resolves on teardown. On teardown every call, picks included, rejects with an `AbortError` (CS-1865, built by CS-1469); the item adds only the caller's own signal. It also takes CS-1469's stated follow-up, threading the engine's end into a load whose request is in flight at a destroy (`loadTileset`, `addTileset`, `addTerrain`, `open`), which isn't filed yet: file one item for both, not two. CS-1866 and CS-1867, CS-1469's filed follow-ups, add no signal and stay apart.
- **Build item 2** overlaps CS-136 (planned, "`converged()`, replacing `whenReady`"). `Engine.whenReady` is CS-136's, and build item 2 doesn't rename it again. The main session either amends CS-136 to take the promise properties as well, or files build item 2 needing CS-136, so that `converged()`'s shape is the model. Under question 2, `Engine.pipelinesReady` is in it only if the owner reopens CS-1719's shape for CS-1717 A's promise.
- **Build item 8** waits for question 4: under 4 A the default units are said once in the API reference, so whether the test asks for a unit per member, per interface or only where it isn't the default depends on that answer.

## Amendments to items that exist

Notes for the main session to add, so no finding becomes a second item for work that's already filed.

1. **CS-978** (`dispose()` everywhere): a child's own `remove()` ends a lifetime too, on `SceneItem`, `Clamp`, `ModelPlacement`, `TerrainRegion` and `ContentItem` (section 3, departure 1). Not the containers' `remove(child)` on `Viewer`, `BudgetArbiter`, `CapScheduler`, `RowSink` and `RenderFeatureMaterials`: those take a child out of a container that lives on, they go to the review with the `removeX` shorthands (departure 2), and none becomes `dispose(child)`. Whether `release()` on counted use stays is CS-978's naming call.
2. **CS-1053** (errors' shared shape) and **CS-1045** (three channels): section 6's lists, rechecked at `0a57c71f60`. The 13 thrown classes that aren't exported, the throw-site counts, and the sample of messages.
3. **CS-107** (internals out of the main entry): the 34 main-entry members typed with WebGPU's own types (section 7), and widening `test/importBoundary.test.ts`'s GPU check from the engine's GPU layer to WebGPU's `GPU…` types, with `RenderTarget`'s shape for the review. This adds a criterion to CS-107, whose done-when is about the channel transport today.
4. **CS-1469** (every public asynchronous call settles), or a follow-up of it: `docs/design/lifetime-and-boundary.md` (rule 1) and `docs/design/pick-query-service.md` still say a pick whose container ends resolves with a reason. The owner's CS-1865 reversed that, and CS-1469's branch doesn't change either note (section 2).

## Costs

No cost here was measured, because none of the moves changes what the engine does per tick: a signal check, a renamed member, or a test. Their run time cost: can't tell, and no Dyno run would separate it from noise. Their cost to users is that each changes public names or signatures before beta.1, which is the reason they go through the review.

## Appendix A: every public call that returns a promise

Generated from `node scripts/apiReference.mjs` at `0a57c71f60`. "Signal" is yes when a parameter is named `signal`, or an options type it takes has a `signal` member (named in brackets). "Progress" likewise for `onProgress`. "Docs say how it fails" is a scan of the call's docs for "reject", "throws", "resolves undefined" or "settles", so a call that states it on a sibling (`View.pickPosition` on `View.pick`) shows "no". The scan missed `Engine.whenReady`'s signal, whose options type (`WhenReadyOptions`) is declared in another file; its row is corrected by hand, and the other "no" rows whose options types live elsewhere (`TilesetOptions`, `GlobeOptions`, `ViewerOptions`, `CastOptions`, `GpuDeviceOptions` and others) were rechecked and hold. When CS-1469 merges, the "Docs say how it fails" column changes for the picks, `View.readHdr`, `World.castRays`, `Clamp.whenSettled` and `Tileset3D.queryRays`, whose docs it rewrites.

| Entry | Call | Signal | Progress | Docs say how it fails |
| --- | --- | --- | --- | --- |
| brep | `SectionClient.run` | no | no | yes |
| brep | `SectionRunner.run` | no | no | yes |
| core | `AssetResolver.resolve` | yes | no | no |
| core | `checkResolver` | no | no | yes |
| core | `Clamp.whenSettled` | no | no | no |
| core | `collectFullDetailContents` | no | no | no |
| core | `Credential.renew` | no | no | no |
| core | `CustomShader.fromSlang` | no | no | yes |
| core | `DataResourceProvider.read` | yes (DataReadOptions) | yes (DataReadOptions) | no |
| core | `EmbeddingTable.search` | no | no | no |
| core | `Engine.addTerrain` | no | no | no |
| core | `Engine.addTileset` | no | no | no |
| core | `Engine.compileShader` | no | no | yes |
| core | `Engine.create` | no | no | yes |
| core | `Engine.loadGltf` | yes | no | no |
| core | `Engine.loadModel` | yes | no | no |
| core | `Engine.loadTileset` | no | no | no |
| core | `Engine.open` | yes (OpenOptions) | no | no |
| core | `Engine.sampleHeightMostDetailed` | no | no | yes |
| core | `Engine.setSkyPack` | no | no | no |
| core | `Engine.whenReady` | yes (WhenReadyOptions) | no | yes |
| core | `FetchProvider.fetch` | yes (ProviderRequestInit) | no | no |
| core | `FileDataProvider.pathOf` | no | no | yes |
| core | `FileDataProvider.read` | yes (DataReadOptions) | yes (DataReadOptions) | no |
| core | `HttpDataProvider.read` | yes (DataReadOptions) | yes (DataReadOptions) | no |
| core | `ITwinResolver.resolve` | yes | no | no |
| core | `loadMoonMap` | yes | no | no |
| core | `MemoryDataProvider.read` | yes (DataReadOptions) | yes (DataReadOptions) | no |
| core | `OffscreenTarget.read` | no | no | no |
| core | `QuantizedMeshTerrain.fromUrl` | no | no | no |
| core | `RayBackend.answer` | no | no | no |
| core | `readWithProgress` | no | yes | yes |
| core | `RenderFeatureRays.castRays` | yes | no | no |
| core | `resolveITwinIModel` | no | no | no |
| core | `ResolverDefinition.resolve` | yes | no | no |
| core | `runBulk` | yes (BulkOptions) | yes (BulkOptions) | yes |
| core | `SlangCache.get` | no | no | no |
| core | `SlangCache.put` | no | no | no |
| core | `SliceScheduler.run` | yes | no | no |
| core | `SourceKinds.kind` | no | no | no |
| core | `SourceKinds.pick` | no | no | no |
| core | `SourceRuntime.open` | yes (OpenOptions) | no | no |
| core | `SourceRuntime.resolve` | yes (OpenOptions) | no | no |
| core | `SourceWriter.commit` | yes | no | no |
| core | `SpatialQueries.castRays` | yes | no | yes |
| core | `Tileset3D.load` | no | no | no |
| core | `Tileset3D.queryRays` | no | no | no |
| core | `UrlResolver.resolve` | yes | no | no |
| core | `VectorLayer.create` | no | no | no |
| core | `View.pick` | no | no | yes |
| core | `View.pickPoint` | no | no | no |
| core | `View.pickPosition` | no | no | no |
| core | `View.readHdr` | no | no | no |
| core | `World.castRays` | no | no | yes |
| crs | `ClientSnapService.snap` | no | no | no |
| crs | `EngineeringFrame.fromBodyFixedBatch` | yes (BulkOptions) | yes (BulkOptions) | no |
| crs | `EngineeringFrame.load` | yes (EngineeringFrameLoadOptions) | no | yes |
| crs | `EngineeringFrame.toBodyFixedBatch` | yes (BulkOptions) | yes (BulkOptions) | yes |
| crs | `georeferenceTileset` | no | no | no |
| crs | `gridSource` | no | yes (GridSourceOptions) | yes |
| crs | `loadGrids` | no | yes (LoadGridsOptions) | yes |
| crs | `loadProj` | no | yes (LoadProjOptions) | yes |
| crs | `pickDesign` | no | no | yes |
| crs | `PickView.pick` | no | no | no |
| crs | `PickView.pickPosition` | no | no | no |
| crs | `refiningSnap` | yes | no | yes |
| crs | `SnapService.snap` | yes | no | no |
| frames | `accuracySpan` | yes (BulkOptions) | yes (BulkOptions) | yes |
| frames | `CoordinateService.resolve` | yes | no | no |
| frames | `FrameCatalog.ready` | yes | no | yes |
| frames | `FrameCatalog.tree` | no | no | yes |
| frames | `loadFrameData` | yes (FrameDataLoadOptions) | yes (FrameDataLoadOptions) | yes |
| frames | `loadFrameRoles` | yes (FrameDataLoadOptions) | yes (FrameDataLoadOptions) | yes |
| frames | `samplePath` | yes (BulkOptions) | yes (BulkOptions) | yes |
| gpu | `GpuDevice.create` | no | no | no |
| ion | `BingImagery.fromIon` | no | no | no |
| ion | `IonTmsImagery.fromIon` | no | no | no |
| ion | `loadIonMoonMap` | yes | no | yes |
| ion | `resolveIonAsset` | no | no | no |
| measure | `measureSpan` | yes (BulkOptions) | yes (BulkOptions) | yes |
| measure | `terrainLineOfSight` | yes | no | no |
| ui | `Viewer.addTileset` | no | no | no |
| ui | `Viewer.create` | no | no | no |
| ui | `Viewer.loadModel` | yes | no | no |
| ui | `Viewer.pick` | no | no | no |
| ui | `Viewer.setGlobe` | no | no | no |
| ui | `Viewer.setSkyPack` | no | no | no |
| ui | `Viewer.suspendPresentationUntil` | no | no | yes |

## Not decided here

- Renaming or reshaping any public name or signature. Each move above is a build item or a question for the review (CS-102) and the owner.
- Which of the four tileset loaders stays, and the other naming questions CS-433 left for the review.
- The error rule itself (CS-1053) and which failures go to `Engine.errors` (CS-1045).
- The lifetime design (CS-1049, built by CS-1511 and CS-978), the pick host API (CS-1611), the user shader contract (CS-1458, CS-1460), the settles contract and its teardown rule (CS-1469, CS-1865), and `Engine.pipelinesReady` (CS-1717 A, CS-1719), which this note only reads.
