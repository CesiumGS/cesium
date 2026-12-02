---
id: CS-1720
title: Defer the render context kernels of features off at the first frame, each behind a wait in its pass
kind: work
state: done
created: 2026-12-01
project: CS-389
needs: [CS-1711]
claimed_by: orch-11-CS-1720
---

**Proposal** (CS-686). Source: CS-1711's executor, 2026-12-01. Why now: the owner wants startup fixed as soon as possible, and these kernels compile before the first frame although their features are off then. Rough size: medium. Decider: the owner. Filed: 2026-12-01.

## Done when

- The render context's kernels for features off at the first frame (AO, FXAA, occlusion culling, picks, ray casts, points, patches, the translucency sort and composite, splats) compile after `Engine.create`, each behind a wait in its own pass, as CS-1711 does for pipelines.
- A feature turned on before its kernel is made waits by name. Nothing draws wrong, and `whenReady` and CS-1719's signal count them.
- Dyno's coldstart and first-pixel runs measure before and after, with run IDs, and the Lab parity suites match the previous commit.
- The later compile round (CS-1711's 40 pipelines, and these kernels) starts once the content workers are up, or yields to their startup. Today it runs beside worker start, and the WebAssembly loads among it, and slows them by 2.8 to 4.6 times on cold loads, which cancels the engine's gain at the first pixel. A quiet before-and-after run shows the first pixel improving, with run IDs.

Not decided here: which features are on by default (CS-1246, and the viewer's defaults).

## Note (2026-12-02, committed with the later round's ordering)

CS-1711's quiet re-measure compared c6d576e27a (run 2026-12-02T03-01-59-643Z-mac-apple) with 56c76f6a32 (run 2026-12-02T03-08-03-720Z-mac-apple), with the same ion round trips. Engine setup was 0.81 to 1.02, so about a tenth shorter. The first pixel showed no clear change, 0.87 to 1.09, because worker start took 2.8 to 4.6 times longer cold: the later compile round competes with it. Asked how to fix that, the owner chose "Fold into CS-1720": "Commit the kernel-deferral proposal (CS-1720) with this added; one larger item." So this item is planned, and it now also orders the later round after the workers.

## Executor's notes (orch-11-CS-1720)

**The map, at the base f23690b8a5.** The render context's first round held 36 kernels beside its 18 surface pipelines (CS-1711's note counted 37). For each: whether its feature can be off at a first frame, and what waits for it now.

| Kernels | Feature | Off at a first frame? | What waits, and where |
| --- | --- | --- | --- |
| `cullPoints`, `writePointArgs`, `splatResolve` | point sets | yes: a kind a first frame doesn't have | the point batch (its keys, `surfaceKeys.ts` `engineKeys`), drawn in no pass and a gap; the cull and the splat resolve skip it (`bundles.ts` `encodeCull`, `points.ts` `drawSplats`, `PointCuller.encode`) |
| `dicePatches`, `writePatchArgs` | patch draws | yes | the patch batch (its keys); the dice pass is skipped, so it stays undiced (`World.ready`) |
| `translucentSort`, `compositeExact`, `compositeMoments` | translucency | yes: nothing blended at a first frame | each blended batch (its keys); the view's translucent passes (`writeTranslucency`), its frame a gap |
| `aoTrace`, `aoDenoise` | ambient occlusion | yes (`View.ambientOcclusion` defaults to off) | the view's prepass and AO (`shadowBlocks.ts`), its frame a gap |
| `fxaa` | FXAA | yes (`View.fxaa` defaults to off) | the present pass (`outputPasses.ts`), its frame a gap |
| `overlay` | overlays | yes (none by default) | `drawOverlays`, its frame a gap |
| `pick`, `pickGather`, `pickTriangle` | picks | yes: none is asked before a first frame | the picks wait in their queues (`Engine.servePicks`) |
| `raycast`, `raycastFeature` | ray casts | yes | the cast waits on a promise (`rays.ts` `castOnce`) |
| `cullRecordsOccluded`, `cullInstancesOccluded`, `writeDrawArgsOccluded`, `retestOccluded`, `hzbLevel0`, `hzbLevel0Pixels`, `hzbReduce` | culling by occlusion | on by default, but a first frame has no pyramid to test against | the view culls by its frustum alone (`prepareOcclusionCull`): the same pixels, so no gap |
| `occlusionQuery` (with the three `hzb*`) | the tiles' occlusion queries | on by default; a first frame has no answers yet | no query is asked (`occlusionPass`): a tile no query answered is visible, so no gap |
| `cullRecords`, `writeDrawArgs` | the cull | no: every frame | kept in the first round |
| `cullInstances` | instances' cull | yes, but it runs for any world with instances, strokes' among them | kept: deferring it needs every such draw to wait, strokes too |
| `present`, `presentLdr` | present | no; `presentLdr` also feeds display stages | kept |
| `scatter` | the tables' upload | no | kept |
| `meter`, `adaptReduce`, `adaptBlur` | exposure | no: automatic exposure by default | kept |
| `lightsAssign` | lights | no: its group is made with the context | kept |
| `depthRange` | the shadows' depth range | no: shadows by default | kept |

**Built.** The 25 kernels compile in the later round with CS-1711's 40 surface pipelines, one `LaterPipelines` for both, so `laterAllMade`, `laterSettled` (and CS-1719's `pipelinesReady`, once it lands) count them by construction. The feature table is one place, `RenderContext.ts` `KERNEL_FEATURES`; a pass asks by feature (`Pipelines.featureState`, `kernelsMade`, `kernelWaits.ts` `featureReady`, `kernelsReady`). A read of one before it is made, or after it failed, throws, naming it, as CS-1711's do. A failed kernel is reported once, kind "pipeline" ("... (ambientOcclusion stays off)"); its feature stays off, with no gap, and nothing in a tick reads it: a point set, patch draw or blended batch that needs it is "failed" (no pass, no gap, its patch draws not waited for undiced), a view goes without the feature, a pick fails at the device, a ray cast rejects. A view feature's gap is per view frame (`ViewFrame.kernelGaps`, cleared as each tick prepares the view), read by `whenReady` (`Engine.kernelsWaiting`); once the kernels settle, every view is drawn again (`RenderContext.redraw`). No shader changed: the descriptors are the same, moved into makers, and the kernels' shared modules are made when first asked for.

**The order.** The round is armed when the context is made and starts at the first message any content worker sends back (`WorkerPool.answered`), or 1 s after `Engine.create` (`LATER_ROUND_WAIT_MS`, `startAfter`), whichever comes first; destroy cancels the wait. It asks for culling by occlusion's and the tiles' queries' kernels first (`LATER_ROUND_ORDER`: those features are on by default), then the surface pipelines, then the other kernels. A pipeline something needs before then (a batch, a view's feature, a pick, a ray cast) starts at once, alone; culling by occlusion and the tiles' queries don't ask (their fallback shows the same visible surfaces). Why this signal: in the CS-1711 re-measure the later round ran from `create` until the workers' first message, which came right as it ended, and the host's own setup after `create` grew by the same span. The first message comes once the host is set up and the workers are at work, so starting there leaves both alone. Any message counts: a worker's first fetch through the page (a job's request), a background load of the engine's own (the star map), a watchdog's answer. On a page whose first worker job is a tileset's, that is after ion's endpoint and the root file, which the page fetches itself, so the round then runs beside the first tiles' fetch and decode rather than over the network waits; where the globe posts a job first, it starts sooner. The decoders' WebAssembly loads inside jobs and can still overlap the round. Which trigger started it, and when, is a mark (`dyno:later-round`, from `Engine.laterRoundStarted`), which the first-pixel analysis shows as a stage. The 1 s bound is a judgment, untuned: no measurement backs it yet. A page whose workers never answer waits 1 s at most, and nothing it draws waits on that.

**Limits.** A view with ambient occlusion, FXAA or overlays on at its first frame draws without them until their kernels are made (they start then), and isn't ready meanwhile. Picks wait in their queues, so the engine ticks (without drawing) until the pick kernels are made. `cullInstances` stays in the first round. Culling by occlusion and the tiles' queries aren't waited for by `whenReady` (no gap: the visible surfaces are the same), but two-phase culling draws in two phases, so the draw order differs and coplanar ties can resolve differently: a Lab or screenshot capture taken at `whenReady` may land on either side of the switch, where at the base it was always on. A capture tool that needs bit-identical output awaits `engine.pipelinesReady` too (CS-1719). A host that drives its own ticks (`engine.stop()`, `renderFrame()`) and picks before the pick kernels are made renders again until the pick settles, or awaits `pipelinesReady` first (`View.pick`). A ray cast before its kernels are made waits for them (`World.castRays`); one after they failed rejects.

**Tests** (fake device, `heldDevice`): `test/engineCreateKernels.test.ts`: the table names each kernel once; none is asked for before a content worker answers, and all are once one does; `startAfter` starts after its bound once, on the signal once, and not after a cancel (fake timers); ambient occlusion and FXAA: the view goes without, not ready, the kernels started at once, then drawn and ready; culling by occlusion: frustum only and no gap until made, nothing asked ahead, then active; a blended batch waits for the composites, then ready; a patch draw undiced and not ready until the dice is made, or, if it failed, never diced and not waited for, one error; a pick waits unsettled in its queue, then is answered; a ray cast waits, then casts; after a failure: one report each, the feature off with no gap, ticks render on, a ray cast rejects, nothing unhandled. CS-1711's tests (`engineCreateLater`, `engineCreateRound`) start the round as the workers' answer would. Mutations, each failing its test: the AO wait dropped; the picks' wait dropped; the translucency kernels left out of a blended batch's keys; the workers' signal not waited for; the dice gate dropped; a failed patch draw waited for.

**Round 2 (after the review, orch-11 2026-12-02).** Merged main with CS-1719: its loss listener and `made` rejection moved into `arm()`, so a loss or a destroy before the round starts rejects `pipelinesReady` and settles `laterSettled`; its resolve and reject are in `begin()`, the failure message from `consequence(key)`; `Engine.create`, `pipelinesReady`, `whenReady` and the handbook's "Starting the engine" name the kernels' features, say `pipelinesReady` can't resolve before the round starts, and that it rejects at a kernel's failure even on a page that never uses that feature. `start()` before `arm()` throws. A cast that resumes after its wait on a destroyed world returns no hits. Tests added (each failing without its line): `whenReady`'s kernel check; `destroy` cancelling the wait; a feature turned off while it waits, and on again after a failure; overlays; a point set; the tiles' query fallback; a pick after the pick kernels failed; the round's order; a loss before the round starts.

**Round 3 (closing pass, orch-11 2026-12-02).** After a loss, every pipeline of the round not made counts as failed (`LaterPipelines.arm`), and what waits for one is called: a ray cast waiting on a kernel whose compile never began now rejects, and a pick fails, where both waited for good. A cast whose world is destroyed during its wait resolves with no hits, or rejects if the compile is lost with it, and the `World.castRays` doc says both. Tests, each failing without its line: a loss with a compile held and with one never begun (a cast rejects, the picks' state is failed), the round's own states after a loss, and the destroy during a wait.

**Measurement (2026-12-02).** Through Dyno at the default bars, from `.bench/` snapshot trees. The first-pixel mode serves one tree per run, so base and tip are two separate runs, and their ratios carry some drift between runs.

- Base: run 2026-12-02T15-20-54-384Z-mac-apple, first pixel by stage, at e81b419655 (main, with CS-1719). Tip: run 2026-12-02T06-50-54-889Z-mac-apple, at a30a70514d (the code; 2141767325 after it only moves `startAfter` and changes types). Dev server and build, cold and warm. In every cell of the tip run, a content worker's first message started the later round (`dyno:later-round`), never the bound. That includes the ion routes, so the round did not wait for ion's round trips there.
- The plain cold start, base and tip interleaved: run 2026-12-02T07-51-07-608Z-mac-apple, cited as the executor recorded it. Most of its loads carried a busy-machine warning and it stopped on the base's first-frame budget, so it reads loosely: pipelines asked for before the first frame 0.46 to 0.47 of the base's, shader modules 0.53, engine setup 0.68 to 0.83, first frame 0.70 to 0.84.
- Run 2026-12-02T06-58-46-751Z-mac-apple is not used: another item's stand-in load ran during it.

Tip against base, in ratios of medians:

- Cold, by stage: the sky's first frame 0.71 to 0.84; the engine and viewer stage 0.50 to 0.59; worker start 0.27 to 0.40.
- First pixel: New York City buildings as opened 0.84 to 0.92, cold and warm; New York City framed at the city 0.94 to 1.02; the default sample 0.99 to 1.01.
- Warm: the sky and engine stages 0.77 to 1.07.

In words: startup is clearly faster, with worker start at a quarter to under half of what it was and the engine and viewer setup about half. The first pixel improves on New York City as opened and is unchanged elsewhere. No route regresses. The earlier reading against CS-1711's run, which showed the default sample slower in the dev server, is replaced by this base run. The 1 s bound is still untuned, and no run reached it. Whether culling by occlusion's kernels coming first changes the tile loads is not compared here, so no claim is made.
