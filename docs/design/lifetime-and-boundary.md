# Lifetime and boundary: containment, handles, counted use, and capabilities at every seam (design, 2026-11-25)

**Status: proposed, with both owner questions answered (2026-11-25).** It merges after its last text round, with no further review round. Q2 is CS-1405 ("View stays (Recommended)") and Q1 is CS-1406 ("Yes, engine measures"), both done decisions. Each row in Appendix D turns its part into code, with its own tests and review.

**Row 1 (CS-1511), built on 2026-12-05.** `scene/containment.ts` holds the shared primitive (`Container`), state kept on a node (`NodeSlots`, `SlotKey`) and counted use (`CountedPool`). Three calls it made, each cheap to change: a View's world, a link's views and a query's names are object references checked at use (a node's dead flag stands for its slot's generation), since the public API keeps objects; a mask with a bit past every view number handed out was built as a complement (every view, all 32 bits, or all but one), so a removed view's bit is cleared only from masks that name views one by one; and a view without a world draws its engine's empty world, so only its background. Slots and generations are the nodes' own (a view's number, a draw's handle) rather than a generic slot table. One part waits: `stringIds` stays module-level, since a `FeatureStyle` bakes its literals' ids into its shader when it is made, before it knows an engine; a follow-up makes them per-engine values.

**What this holds:** the engine's lifetime and boundary design, for CS-1049. The normative part is the next section, about a page. The appendices hold the evidence: today's code against each rule, the full list of tables to convert, the review notes placed under the rules, and the rows of work for the main session.

**Why it was reframed.** The owner asked for one design on 2026-11-25 ("Yes, one note"), after CS-848's and CS-1338's fix rounds kept opening new holes. This note's first draft and its two fix rounds then found 9, 6 and 4 Importants. An unanchored read of all of them found the cause: the draft replaced the code's side tables with its own, namely referrer lists, a row table keyed by strings, and lists of exceptions. That is the same mistake one level up. The owner chose "Reframe on handles". A fresh review of the reframe found it a sound core, and added a third relation (shared counted use), the dependents' outcome, and the full list of tables. Appendix E says what the earlier drafts had, and why each went.

**What it joins.**

- `dispose()` as the one word for end of life (CS-976 A, renamed by CS-978).
- Create, dispose and create again at once (CS-708, `test/strictMode.test.ts`).
- `Engine.create`'s signal (CS-763).
- "Destroyed means closed" ([content-source-seam.md](content-source-seam.md)).
- CS-972's deferred GPU destruction (`destroyGpu`), now on main.
- CS-1188's trust boundary (`packages/core/src/boundary/`, and [trust-boundary.md](trust-boundary.md) on CS-1188's branch).
- CS-1400 ("Through IR too"): a render feature's code crosses the boundary as IR.

It folds in CS-1318: a world ending while a view still shows it.

**What it read.** Main at `59b23180fc`, which includes CS-972. Line numbers on main are as of that commit. The branches in flight are read in place: CS-848 (`a48401064f`), CS-1338 (`d11a24ea6c`), CS-1188 (`c254542fe9`), CS-556 (`71e744c430`) and CS-88 (`092d7db39e`). It also read the reviews of CS-808 and CS-572. Paths are under `packages/core/src/` unless they start with `test/`, `docs/` or `examples/`.

## The design

The engine has three relations between its objects, and no fourth.

**Containment** is ownership. Every node has exactly one container. A container's `dispose()` first marks it dead, then ends its children, newest first, then itself. A child's own `dispose()` takes it out of its container. Creating anything in a dead container throws, an async call rejects, and a call in flight when its container ends rejects with an `AbortError`. Picks, `World.castRays` and `Clamp.whenSettled` follow the same rule (CS-1865, 2026-12-05, which reversed CS-1540's exception for picks; [pick-query-service.md](pick-query-service.md)): a pick whose view is removed, whose world ends or whose engine ends rejects with an `AbortError`, and so does a ray cast whose world ends and a clamp wait whose clamp is removed or whose engine ends. A pick that finds nothing, or ends another way (superseded, disposed, view disabled, queue full, failed, unsupported), still resolves to `undefined`. One signal tree follows containment: the engine's signal (CS-763's, when given) is the root, and each load or job takes a child of its container's signal.

**References** are how one node names another it doesn't contain. As built (row 1), a reference is the object itself, checked for a dead flag at use inside the engine: ending a node sets its flag, so every reference to it stops resolving at once. Draws, meshes and transforms keep their `{ index, generation }` handles (`scene/world/types.ts:352-357`); a View's number carries a generation of its own.

**Shared counted use** is how several users share one resource that none contains: a render target's shared state, a custom shader's buffers and textures, an interned string, or a decode cache's entry. One pool holds the count, and the pool is contained by one container. Each user acquires through the pool and releases in its own `dispose()`. The resource ends with its last user's release, never before.

The rules:

1. **The tree.** The node kinds are a closed list:
   - the Engine;
   - a World and a View;
   - a link between views;
   - content (`SourceContent`, with its placements) and a tileset (the globe included);
   - a render feature's registration;
   - a standing query.

   The Engine contains its Worlds, its Views, its links, the source runtime, its standing queries, the jobs and the device. A World contains its placed content, its tilesets, its render features and its device mirror. Content not yet placed is contained by the source runtime, and content a source opens for it is contained by that content. A registration is contained by its registrant. A Tile isn't a node: it is data in its tileset's own state. A RenderTarget isn't a node either: it is the host's canvas or offscreen target, which views share by counted use.
2. **Every other relation is a handle.** A view's world, a link's two views, a query's view and world, and an item's parent are handles, resolved at use. State a node derives from a handle records the handle it resolved, and is dropped when the handle resolves to something else. View IDs gain a generation. An index stored without its generation (a view's bit in a draw's mask) is cleared by the slot's container before the slot is reused.
3. **Dependents end through their target's container.** A holder that means nothing without its target is ended when the target ends. The target's container finds such holders by scanning its own children's handles: a scan of its own slots, not a list the target keeps. A link ends with either of its views, as `removeView` ends it today (`scene/Engine.ts:1619-1623`). A standing query ends with the view, world or anchor's world it names, and is reported once. Whether an item depends on its parent depends on who set the parent handle. An item whose host-set parent ends doesn't depend on it: it resolves to its world's root and is reported once. An item the engine made for a reference (`SourceHost.reference`) ends with its parent item (owner, 2026-11-29, CS-1556). A view whose world ends stays (CS-1405).
4. **Counted use ends with the last user.** Each shared resource has one pool, contained by one container, as listed in Appendix B. A user's `dispose()` releases its use. No other path ends a counted resource. A pool's own retention (a cache keeping a result after its last waiter) counts as one use, released by the pool's eviction (owner, 2026-11-29, CS-1556).
5. **No table keyed by a node.** A node's engine-side and device-side state lives on the node itself (`NodeSlots`), or in a bit per view number. No `Map`, `WeakMap`, `Set` or `WeakSet` anywhere in the engine is keyed by a node kind, or by `object` used with a node. Main has 26 (Appendix B), and row 1 converts them.
6. **One way each resource ends.**
   - Engine-side children end through the tree.
   - A world's device state ends through its device mirror, which the world contains.
   - GPU memory ends through `destroyGpu`, and shared resources through their pool.
   - No device method ends a scene node.
7. **The internal device seam isn't a capability seam.** The WebGPU device is engine code. It holds the whole Engine (`render/webgpuDevice.ts:112`), and calls engine-wide code with it (`:224`, `:228`), so import tiers can't bind it. Two tests bind it: rule 5's table check, and row 1's device test, which finds no call under `render/` or `webgl2/` that ends a scene node. It is never handed to registered code, and rule 8 doesn't apply to it.
8. **Registered code gets a capability.** A content source, a render feature or a data provider bridge gets one frozen object that the engine builds. Every function on it is an inlet or an outlet. An outlet is a function with an empty parameter list, annotated like any inlet. It has no accessors, no Proxy, no engine object, and no structural copy of an `@internal` member. It is revoked when its container ends, and each member then does what its annotation says. A public render feature's code crosses as IR: IR functions and the built-in kinds only. Engine-internal features keep native Slang (CS-1400).
9. **Outcomes are annotations on the schema, in one byte unit.** Every schema node an inlet can refuse or apply carries its outcome as data, at any depth: on the root, and on each case of each tagged schema, however nested. A node with no annotation of its own takes its nearest annotated ancestor's. An annotation gives the node's byte charge, what a refusal does (throw, invalidate or drop), what a call after its container ends does, and its apply rules. Apply rules keep the two-outcome rule: a pushed value applies to what is resident, or is dropped or invalidated so the source's reload brings it. The prose table is generated from the annotations. Typed arrays count their bytes, and strings 2 bytes per UTF-16 code unit, charged at copy-in. Every inlet has a per-call byte budget, and a source's queue budget is at least its push budget, by the constants themselves. Retained bytes are charged from the engine's own meter (CS-1406). Op and node counts stay only as CPU bounds.
10. **Thread kinds and declarations.** A member of an object that registered code supplies, which holds a function the engine calls later, is a `callback` or a `handle`, never a `snapshot` (`thread/protocol.ts`). A declaration is enforced where its effect happens (the inlet, the draw, the pass, the device), not checked once on a list.

**How far handles reach.** Inside the engine, for now. The public API keeps objects (`View`, `World`), whose getters resolve the handles they hold. Handles in the public API belong to CS-102 and to the worker façade, whose wire already names nodes by ID.

The view bit is the exception: it already leaves the engine.

- `Engine.viewBit` is public and documented as "stable for the view's lifetime" (`scene/Engine.ts:1596-1602`).
- `World.setViewMask` takes raw masks, and examples store bits (`examples/frames-explorer/gapInset.ts:113`, `examples/frames-explorer/globe.ts:412`).

A 32-bit mask can't carry a generation. So row 1 clears a removed view's bit inside the engine, but a host that stored the bit still holds a stale one. The public form is CS-102's (row 10).

**The tests.** Each row in Appendix D writes the tests for the code it builds. Row 1 writes:

- **`test/ownershipTree.test.ts`**, on the fake WebGPU device with `strictSubmits` (`test/fakeGpu.ts:429`) and on the fake WebGL 2 context (`test/fakeGl.ts`). Its cases:
  - one per container kind: ending it ends each child once, newest first, and every create on it afterward throws or rejects;
  - one per dependent kind: a link, and a query naming a view, a world or an anchor;
  - one per counted pool: two users in two containers, ended in both orders, and the resource ends exactly once, after the last;
  - one per handle use, checking its stated outcome;
  - CS-1318's case: the next submit after a world ends is accepted;
  - a re-pointed view: nothing derived from the old world reaches its tick.
- **The table check, in `test/seams.test.ts`.** It covers every `Map`, `WeakMap`, `Set` and `WeakSet` under `packages/core/src`, in every directory, `webgl2/` and `streaming/` included. It resolves each key type with the checker and refuses a node kind. For a key typed `object` or `unknown`, it reads every `get`, `set`, `has`, `add` and `delete` call on the table, and refuses one whose argument is a node kind. So memo tables over non-nodes (headers, DOM elements, frozen values, a scale) pass with no allowlist. It names the line. Arrays indexed by a slot and state held in closures aren't tables. Rule 2's re-pointed-view case covers them: a standing query's last revision (`query/queries.ts:516`) is one.
- **The device test, in `test/seams.test.ts`.** No call under `render/` or `webgl2/` ends a scene node: `dispose`, `destroy`, `remove*`, `unlink` or `unregister*` on a receiver whose type is a node kind.

Row 5 writes:

- `test/capabilityWalk.test.ts`. It walks what the engine made from each capability, and stops at typed arrays, an `Error`'s `stack`, values the source owns, and promises' results it didn't make. It refuses an object that isn't frozen, an accessor, a Proxy (`util.types.isProxy`), an engine object, and a function that isn't an inlet or an outlet. It requires a complete annotation on each root and tagged case, then revokes each capability and checks every member against its annotation.
- `test/inletTable.test.ts`, which fails when the generated table is stale.
- `test/publishedTypes.test.ts`, which compiles consumer probes against the declarations with `@internal` stripped.
- The `test/sourceSeam.test.ts` cases that drive each annotated outcome.

## The owner's answers

**Q1, retained bytes: CS-1406, "Yes, engine measures" (2026-11-25).** The engine charges what it holds from its own meter: the bytes it copied in at a sink's `put`, and measured GPU bytes for uploads, as CS-556 does for models. `settle` covers only the source's own memory, capped at its want's bytes. Rule 9 follows this answer.

**Q2, a view whose world ends: CS-1405, "View stays (Recommended)" (2026-11-25).** When its world ends, a view stays in the engine. `View.world` becomes optional, and the view draws only its background until it is given a world. Picks through it settle with the reason `"no-world"` ([pick-query-service.md](pick-query-service.md)), and queries through it answer nothing.

## Appendix A: today's code, by rule

Each item names where main or a branch holds or breaks the rule. A row in Appendix D fixes each break.

**The tree (rule 1).**

- `Engine.removeWorld` (`scene/Engine.ts:1535-1554`), `Engine.destroy` (`:2403-2419`) and `World.destroy` (`scene/World.ts:2193-2212`) end children in three hand-kept orders. `Engine.destroy` ends no tileset, link or standing query. `World.destroy` ends none of its children (CS-1318).
- These refuse under a dead container: `World.add(content)` (`scene/World.ts:970`), `addTileset` after its world went (`scene/engineContent.ts:121-125`), and `Engine.sources` before its runtime was made (`scene/Engine.ts:1311-1314`).
- These don't refuse: `World.add(tileset)` (`scene/World.ts:989-991`); the World's writers (`addMesh` `:584`, `addPatchMesh` `:618`, `addDraw` `:777`); `createWorld` (`scene/Engine.ts:1510`) and `addView` (`:1556`) after `Engine.destroy`; `link` (`:1666`) with a removed view; and `removeWorld` of a world it doesn't hold (`:1547-1552`).
- On CS-848's branch, render features live in a side table keyed by engine (`render/features/registry.ts:125` there). They end through `RenderDevice.releaseWorld` (`render/webgpuDevice.ts:229` there), which WebGL 2 leaves empty (`webgl2/device.ts:209` there): the gate's I-2.
- On CS-88's branch, one-off loads take `AbortSignal.any([signal, this.loads.signal])` (`scene/Engine.ts:1032-1048` there), already a parent and child signal.

**References (rule 2).**

- Draws, meshes and transforms are `{ index, generation }` handles (`scene/world/types.ts:352-357`, `:411`).
- View IDs are slots with no generation. `addView` pops a free ID (`scene/Engine.ts:1586`), and `removeView` pushes it back (`:1624-1629`), last in first out. So a draw's view mask (`World.setViewMask`) and `SceneItem`'s `viewMask_` keep a bit that the next view reuses: CS-572's review. A standing query whose view was removed reads `viewBit` of a deleted ID (`:2041`), which is `(1 << undefined) >>> 0`, view 0's mask.
- A standing query already re-resolves its query each tick (`query/queries.ts:557`, and `queryRoute`, `scene/Engine.ts:2009-2041`). Its last revision (`asked`, `queries.ts:516`) survives a change of world, so a world with a lower revision isn't asked again until it passes it (`:560`).
- `View.world` is a settable object reference (`scene/View.ts:407-417`) that accepts a dead world or another engine's. Its setter drops the clip mask, and nothing else derived from the old world.

**Dependents (rule 3).** `removeView` ends the links on the view (`scene/Engine.ts:1619-1623`), and `removeWorld` removes the views that show the world (`:1544-1546`). Nothing ends a standing query whose view, world or anchor ended.

**Counted use (rule 4).**

- A custom shader's users are counted across worlds (`scene/world/draws.ts:262-275`, `ShaderBindings`), and `World.destroy` drops its draws' uses (`scene/World.ts:2198-2199`).
- A world's table strings go back to the shared, module-level table (`stringIds`, `scene/World.ts:2201-2206`).
- Views that share a render target are counted per tick (`render/view/engineRaster.ts:159-161`, `render/view/renderTick.ts:251-268`). The target's lasting shared state sits in `targetFrames` (`engineRaster.ts:62`).
- CS-572's planned decode cache has no pool yet.

**Tables (rule 5):** Appendix B.

**One way to end (rule 6).** `World.destroy` ends its mirror (`scene/World.ts:2210`). The WebGL 2 mirror's `destroy` is empty (`webgl2/device.ts:103-104`), correctly, since it holds nothing. `destroyGpu` (`gpu/deferredDestroys.ts:87`) is the one way code under `scene/` and `render/` destroys GPU memory, held by `test/gpuDestroySeam.test.ts`.

**The device seam (rule 7).** `WebGpuDevice` takes the whole `Engine` (`render/webgpuDevice.ts:112`), not the narrower `DeviceHost` that `scene/renderSeam.ts` defines. It passes the Engine on to `render` (`:224`) and `serveIdlePick` (`:228`).

**Capabilities (rule 8).**

- `ContentSinks.draws` is a `Proxy` over the live World (`source/content.ts:811-853`): any property falls through to the world (`:819-822`), bound to it (`:852`). A source reaches `World.addPatchMesh` and `World.items` (CS-1338 C).
- `DrawSink` carries `acceleration: AccelerationStructures` (`streaming/DrawSink.ts:28`).
- The host a source gets isn't frozen (`source/runtime.ts:460-473`). Its `fetch`, `clock` and `budget.resident` are getters (`:461`, `:467`, `:448`). `jobs.submit` returns the pool's live `Job`, with a `state` getter (`io/Jobs.ts:255-263`).
- On CS-556's branch, the model sink takes the decoded asset by reference (`source/models.ts`), safe only while just the engine's own kinds get a working sink (`source/runtime.ts:501` there).
- On CS-848's branch, `RowsContent` (`scene/rows.ts:81` there) copies `@internal` `SourceContent.rows`. So a consumer's `follow(c)` fails to compile (the gate's I-1), which `test/internalMembers.test.ts` can't see.
- The render feature context is the model capability (`render/features/context.ts:1-48`, `:184`, `:557`). `test/renderFeatureSeams.test.ts` walks it, and its walk already stops at typed arrays (`:106`) and an `Error`'s `stack` (`:113`).

**Annotations (rule 9).**

- On CS-1188's branch, `INLETS` (`source/inlets.ts:289-351` there) holds each inlet's name, schemas and byte budget. Refusal outcomes and apply rules are only in prose.
- `PUSH` is a tagged schema (`:202-215`). `OP` is tagged inside its change set (`:176`, `:190-191`), and an image's pixels are tagged by format (`:134`).
- CS-1338's branch adds `columns` and `schema` pushes, and deleted the `columns` apply rules (CS-1338 B).
- The two-outcome rule has one stated loss: samples past `MAX_BUFFERED_SAMPLES` are dropped, reported (`source/runtime.ts:44-47` there).
- A push after close is dropped (`:49`), since it comes from outside any load and a throw would reach no one. A put after close throws into the source's own load.
- Seven units of account today:
  - ops: `MAX_QUEUED_CHANGES`;
  - keys: `MAX_INVALIDATION_KEYS`;
  - nodes: `MAX_NODES`;
  - typed-array bytes: four 256 MiB budgets;
  - self-declared bytes: `settle`;
  - string bytes: only in CS-1338's plan;
  - samples: `MAX_BUFFERED_SAMPLES`.

  A key (`KEY = s.string()`) has no `max`. So one push of 1 048 576 keys of 200 characters, 400 MiB at 2 bytes a unit, passes every per-push bound and overflows CS-1338's planned queue bound (CS-1338 A).

**Thread kinds and declarations (rule 10).**

- `ContentSource`'s `queries` and `writer` are `callback` (`thread/protocol.ts:544-553`).
- On CS-848's branch, `RenderFeatureDeclarations`' `ids` and `rays` are `snapshot` but hold functions (`thread/protocol.ts:699-702` there, the gate's I-3).
- A push from content that declares `pushes: false` is refused at the inlet (`source/runtime.ts:483`).
- On CS-848's branch, `opaque` is enforced at the draw (`render/features/context.ts:336-342` there). The device at registration isn't: only the declared `renderer` string is checked (`registry.ts:253` there).

## Appendix B: the tables and pools

**The 26 tables keyed by a node on main.** Row 1 converts each to state on the node (`NodeSlots`) or, for per-tick scratch, to a bit per view slot. "Scratch" means it is cleared and rebuilt each tick.

| # | File and line | Table | Keyed by |
| --- | --- | --- | --- |
| 1 | `camera/CameraLayer.ts:115` | `states` | View |
| 2 | `camera/CameraLayer.ts:116` | `resolvers` | World |
| 3 | `camera/CameraLayer.ts:118` | `unwatchResolvers` | World |
| 4 | `camera/CameraLayer.ts:119` | `tables` | World |
| 5 | `camera/CameraLayer.ts:120` | `clocks` | World |
| 6 | `render/view/engineRaster.ts:50` | `cityLightPlaces` | View |
| 7 | `render/view/engineRaster.ts:61` | `viewFrames` | View |
| 8 | `render/view/engineRaster.ts:63` | `worldFrames` | World |
| 9 | `render/view/engineRaster.ts:64` | `overlayResources` | View |
| 10 | `render/view/engineRaster.ts:69` | `probes` | View |
| 11 | `render/view/engineRaster.ts:158` | `persistent` | View |
| 12 | `render/view/engineRaster.ts:161` | `drawnViews` (scratch) | View |
| 13 | `render/view/occlusionPass.ts:444` | `wakes` (module-level) | View |
| 14 | `render/view/renderTick.ts:160` | `raysBefore` (module-level, `object`) | the Engine, by use |
| 15 | `render/view/geometryStats.ts:120` | `cache` (module-level, `object`) | World, by use |
| 16 | `scene/Engine.ts:409` | `renderers` | View |
| 17 | `scene/Engine.ts:775` | `bodyCameras` | View |
| 18 | `scene/Engine.ts:786` | `farAnchors` | View |
| 19 | `scene/Engine.ts:821` | `viewWatches` | View |
| 20 | `scene/Engine.ts:823` | `viewKeys` | View |
| 21 | `scene/Engine.ts:827` | `dirtyViews` | View |
| 22 | `scene/engineScene.ts:22` | `viewIds` | View |
| 23 | `scene/engineScene.ts:23` | `viewMotion` | View |
| 24 | `scene/engineScene.ts:77` | `selections` | World |
| 25 | `scene/gltfModel.ts:354` | `models` (module-level) | World |
| 26 | `scene/HeightClamping.ts:148` | `listening` | a tileset |

On CS-848's branch, `registries` and `viewInfos` (`render/features/registry.ts:125`, `:127` there) are `WeakMap<object, …>` used with the Engine and a View, so the check refuses them too. Row 2 moves them into the world's and the view's slots.

**What the check passes on main.** It passes these with no allowlist, because their keys aren't nodes:

- `viewScales` (`scene/viewAnchorState.ts:25`) is on the view itself (`view.anchorState`), keyed by a scale object.
- Eight other memo tables are keyed by `object` but never used with a node: `io/fetchProvider.ts:150` and `:688` (headers), `render/post/glare.ts:576` (values), `scene/deviceChoice.ts:182` (a navigator), `scene/touchGestures.ts:350` (an element), `scene/world/variants.ts:76` (an identity), and `streaming/tileCurvilinearMap.ts:525` (a key).
- Tables keyed by a `Tile` live in their tileset's or globe's own state (`streaming/tilesetState.ts`, `globe/`).
- Tables keyed by a `RenderTarget` key a host object that views share: `render/view/engineRaster.ts:62`, `:159-160`, and `webgl2/device.ts:135`, `:168`.

**The pools (rule 4).**

| Resource | Pool | Contained by | Today | Row 1's conversion |
| --- | --- | --- | --- | --- |
| A render target's shared state | the target pool | the Engine's raster | `targetFrames` (`engineRaster.ts:62`), kept until the target is collected; `viewsPerTarget` and `sharedTargets` (`:159-160`) counted per tick | A view acquires its target when it is added, and releases it in its `dispose()` or when its target changes. The target's shared state ends at the last release. As built, whether a target is composited is still decided each tick: the render tick counts each target's enabled views (`TargetFrame.enabledViews`), and a target with two or more is shared. |
| A custom shader's buffers and textures | `ShaderBindings` | the Engine's render context | counted across worlds (`scene/world/draws.ts:262-275`) | Stays. Each world's `dispose()` releases its draws' uses, as `World.destroy` does (`scene/World.ts:2198-2199`). |
| An interned string | `stringIds` | the Engine (module-level today) | released per world (`scene/World.ts:2201-2206`) | Moves from module level into the Engine's context. |
| A decode cache's entry | the decode cache | the source runtime | planned (CS-572) | Built by CS-1558 (row 9's follow-up), with a byte charge (rule 9) and an annotation. |

## Appendix C: review notes, placed under the rules

**CS-88 (one-off loads onto Jobs).**

- **The signal tree** (rule 1). The engine's signal is over each container's, and each container's is over its loads' and jobs'.
- **GlareKernels owns its loads** (rule 1). Its loads' controller is its child, aborted in its own `dispose()`. The engine-wide list and its `destroyed` flag (`render/post/glare.ts:112` there) go.
- **Star and sky-pack loads** (rule 1). A replaced load is a child that is ended, which aborts its signal. `starToken` and `packToken` go.
- **Calls after dispose** (rule 1). `backgroundLoad`, `setStarMap` and `setSkyPack` after `dispose()` throw or reject, naming the disposed engine. An `AbortError` means the container ended. `undefined` from `setSkyPack` means a later call replaced it: the replaced load's own promise rejects with an `AbortError`, which `setSkyPack` turns into `undefined` while its engine is live.

**CS-808 (data providers).**

- **Providers are borrowed, never disposed** (rule 1). The host owns a provider. The engine holds it without containing it, and ending the engine drops the reference, not the provider.
- **The bridge's `dataRead` is an inlet** (rules 8 and 9). Its schema is annotated with the name check run once at the seam, `maxBytes` enforced on the page after the read, a refusal that throws to the worker, and a call after its scope ends that throws.
- **`DECODER_SCOPE` is engine-owned** (rules 1 and 5). The decoder provider is contained by the engine's pool (`EngineOptions.decoders`), not set globally, last writer wins.
- **Module state is a side table** (rule 5). `proj.ts`'s loaded and sources caches and `dataSourceKey`'s counter move into their container.

**CS-572 (scene items).**

- **An item's parent is a handle** (rule 2), not ownership. Re-parenting sets the handle, after a check that it makes no cycle. When the parent ends, the item resolves to its world's root and is reported once (rule 3). The transform table still contains the transforms, and `removeTransform` clears its children's parent handles rather than freeing their trees.
- **Content as content's child** (rule 1) is a containment edge. Content a source opens through `SourceHost.reference` is contained by the content that opened it, and its wants go through its container's `BudgetClient`.
- **A decode cache** is a pool (rule 4), contained by the source runtime, with a byte charge and an annotation (rule 9). Without them, a cache hit brings back pre-push state, which breaks the two-outcome rule.
- **The view-bit bug** (rule 2) is fixed inside the engine by row 1. Its public side is CS-102's (row 10).

## Appendix D: the rows, for the main session

"The tree" is row 1, and the main session files its number. Each row writes the tests for the code it builds. CS-1405 (Q2) and CS-1406 (Q1) are the answered decisions.

| # | Kind | Item | Project | Title | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | work (new) | the tree | CS-191 | Containment, handles and counted use: Engine, World and View end their children through `dispose()`, and no table is keyed by a node | CS-1049, CS-972, CS-1405 |
| 2 | work (amend) | CS-848, next round | CS-191 | (as is) | CS-1049, row 1, row 5 |
| 3 | work (amend) | CS-1338, next round | CS-191 | (as is) | CS-1049, row 5, CS-1406 |
| 4 | work (amend, then plan) | CS-1189 | CS-191 | (as is) | CS-1188, row 5 |
| 5 | work (new) | CS-1188 follow-up | CS-191 | Outcomes as annotations on the schema, one byte unit, and the capability walk | CS-1188, CS-1049, CS-1406 |
| 6 | work (new) | CS-556 follow-up | CS-191 | The model sink as a capability: an opaque decoded-asset handle, annotated | CS-556, row 4 |
| 7 | work (amend) | CS-978 | CS-437 | (as is) | CS-976, row 1 |
| 8 | work (amend) | CS-808, next round | (its own) | (as is) | CS-1049 |
| 9 | work (amend) | CS-572's follow-ups: CS-1557 (the parent handle) and CS-1558 (the decode cache pool) | (its own) | (as is) | CS-1049, row 1 |
| 10 | note (amend) | CS-102 | CS-437 | The public view bit: a mask that can't carry a generation | CS-1049 |

**Order.** Row 1 can start now (CS-972 has merged and CS-1405 is answered). Row 5 starts once CS-1188 merges. Row 2 follows rows 1 and 5. Rows 3 and 4 follow row 5, and row 6 follows row 4. Row 7 follows row 1. Rows 8, 9 and 10 take this note now, and adopt row 1's and row 5's pieces as those land.

**What each row builds, with its tests.**

1. **The tree.**
   - Containment as one shared primitive that every container uses: `dispose()` on Engine, World and View, with `destroy()` kept as an alias until row 7. `removeWorld` becomes take out, then dispose. Create on a dead container throws.
   - The 26 tables become state on their node (`NodeSlots`), or bits per view slot (Appendix B).
   - The pools: render targets acquired and released by views, and `stringIds` moved into the Engine.
   - View IDs gain a generation, and a view's bit is cleared from every mask before reuse.
   - `View.world`, links and standing queries hold object references, checked for a dead flag at use. Dependents end through their target's container, and a view whose world ends stays, as CS-1405 decides.
   - Tilesets are contained by their world.
   - CS-88's four notes, and CS-1318's test and Minors.
   - Tests: `test/ownershipTree.test.ts`, and the table check and the device test in `test/seams.test.ts`.
2. **CS-848's next round.**
   - Delete `releaseWorld`, `follow` and `RowsContent`. Route rows by the custom sink's ID.
   - Features are contained by their world. Registration is on a live world of this engine, on a device that can run it.
   - The public registration takes IR functions and the built-in kinds only, with no user Slang. Engine-internal features keep native Slang (CS-1400).
   - `registries` and `viewInfos` move into slots.
   - `ids` and `rays` become `callback`. The registrar and the stage handle get annotations in row 5's format.
   - Features end with `dispose()`.
   - Tests: its own cases in `test/renderFeatureSlots.test.ts`, the protocol check in `test/threadProtocol.test.ts`, and a registration probe in row 5's `test/publishedTypes.test.ts`.
3. **CS-1338's next round.**
   - Annotations on its `columns` and `schema` push cases (restoring CS-1338 B's apply rules) and on its B-rep sink.
   - Strings are charged (CS-1338 A).
   - B-rep patches are written through the engine's grant (CS-1338 C).
   - Tests: the `test/sourceSeam.test.ts` cases its annotations drive.
4. **CS-1189.**
   - The draw sink becomes a frozen capability, and `acceleration` moves to `TilesetHost`. Engine writers go on the grant.
   - The render feature context goes through CS-1188's boundary.
   - `fetch`, `clock` and `resident` become outlets, and `jobs.submit` returns a frozen handle.
   - CS-102 records the change to `@experimental` `SourceHost`.
   - Tests: its walk and annotation cases.
5. **The CS-1188 follow-up.**
   - The annotation format in CS-1188's schema module (byte charge, refusal, after-end and apply), on every node that needs one, and the table generated into `trust-boundary.md`.
   - Strings charged at copy-in. A byte budget for every inlet. Samples counted in bytes. The queue budget checked against the push budget at load.
   - Tests: `test/capabilityWalk.test.ts`, `test/publishedTypes.test.ts` with the content seam's probes, `test/inletTable.test.ts`, and the `test/sourceSeam.test.ts` cases for today's annotations.
6. **The CS-556 follow-up.**
   - The decoded asset crosses as an opaque handle, with its annotation.
   - Tests: its walk and sink cases.
7. **CS-978.** It renames the rest of the engine to `dispose()` and removes row 1's aliases.
8. **CS-808's next round.** Appendix C's four notes. `dataRead`'s annotation lands with row 5.
9. **CS-572's follow-ups.**
   - An item's parent as a handle, with a cycle check and a re-parent operation.
   - Content as content's child.
   - The decode cache as a pool, with its charge and annotation.
   - Tests: its own.
10. **CS-102.** The public form of the view bit:
    - views named by handle;
    - or a mask built from views at each call, which the engine checks;
    - and what `Engine.viewBit` and `World.setViewMask` become.

    Row 1's in-engine clear doesn't reach a bit a host stored.

## Appendix E: what the earlier drafts had, and why each went

| The earlier draft had | Why it went | Now |
| --- | --- | --- |
| Referrer lists, and references classed as fixed or re-pointable (round 1's rule 9) | A list every referent keeps of who refers to it is a side table. Each new kind of reference needed a class and a case. | Handles stop resolving when their target ends. Dependents are found by their target's container scanning its own children. |
| Standing queries owned by the world they ask about, or by their view (rounds 0 to 2) | A query that names a view can change world each tick, so ownership by either was wrong for one case or the other (round 2's N4). | A query is contained by its registrant, and ends as a dependent of what it names. |
| A row table keyed by strings (`SourceHost.changed#features.changes.ops[*].op#insert`) | Keys had to be made up for nested tags (N2), and the table could drift from the schemas. | Outcomes are annotations on the schema nodes, and the table is generated. |
| Exception lists (`changed` drops; `cancel` does nothing; `open` isn't called again; device members allowed to take views) | Each list grew with each round (N1). | Each outcome is an annotation on its own node. The device seam is engine code, bound by the table check and the device test. |
| A check on device members' parameter types | It refused today's `render` and `servePicks` (N1), and it couldn't see a table keyed by a node. | The table check, by key type and by use, everywhere. |
| "Two relations, and no third" (the reframe's first text) | Shared resources (render targets, custom shaders, strings, a decode cache) are neither contained nor handles. | Shared counted use is the third relation. |
| Q2 answered by the design (the reframe's first text) | Removing a world can end its views by containment, so the design allows both answers. | Q2 went to the owner, who answered CS-1405: the view stays. |
| A tree item that wrote every row's tests (N3) | It waited on rows that came after it. | Each row writes the tests for the code it builds. |
