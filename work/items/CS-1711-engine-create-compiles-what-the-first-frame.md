---
id: CS-1711
title: Engine.create compiles what the first frame draws first, and the rest after, so the first frame doesn't wait on every pipeline
kind: work
state: done
created: 2026-12-01
project: CS-389
claimed_by: orch-11-CS-1711
---

## Done when

- A written map of which pipelines the first frame draws (the sky, the globe, the default content's kinds) and which wait until later (post stages, effects not on, kinds not yet present), against the code at its base commit.
- `Engine.create` resolves once the first frame's pipelines are ready, and the rest compile after it without blocking a tick. A pipeline that's needed before its compile finishes waits for it by name, and nothing draws wrong or flickers.
- Dyno's coldstart and CS-1702's time-to-first-pixel run measure before and after, with run IDs, in the dev server and the production build. The Lab parity suites match the previous commit.
- GPU safety: nothing changes in the shaders. On a lost device, the later compiles restart with the context (CS-1645).

## Notes

From CS-1702's breakdown (Run 2026-12-01T17-42-53-745Z-mac-apple (CS-1702)): in the production build, the engine and viewer setup is nearly half of the default sample's time to first pixel, essentially one long pipeline round now that CS-764 made it one. The owner, 2026-12-01, chose this among the next startup fixes ("that slow loading is killer, need to get that fixed asap").

Not decided here: the engine's public startup API beyond `Engine.create` resolving earlier; recovery itself (CS-1645).

### Executor's notes (orch-11-CS-1711)

**The map, at the base 70350ab142.** `Engine.create` waited for one round of 118 compiles (counted on the fake device). What a first frame draws with, the sky, the globe's tiles and the default content's triangles:

- the atmosphere's tables (3), the sky's pipelines (11: the sky, its view and tables, aerial perspective, the sun's light, the stars and their cull, the environment from the table), image-based lighting (7), the mip generator for glTF's two texture formats (2) and the sample-rate probe (1);
- the render context's kernels and passes (37): the cull, occlusion culling, the point cull and the patch dice, the splats, ambient occlusion, present (with and without FXAA's image), FXAA, the overlay, the picks' kernels, the scatter upload, the ray casts, the exposure meter and the eye's adaptation, the lights, the depth range, translucency's sort and composites, the depth pyramid and the tiles' occlusion queries;
- 18 of the engine's 58 surface pipelines: those a plain mesh is drawn or asked for with in any pass (opaque, its depth, the sun's shadows, height captures, the ambient-occlusion prepass and picks, one- and double-sided, cut out or not where the pass has it).

What waits until later, the later round (40 compiles, all surface pipelines from the one large surface module): lines (1), point sets (1), instances (2), patch draws (26, with their trimmed and pick variants) and translucency (12: the lists, the moments and their color, for meshes and patch draws). Already lazy at the base and unchanged: the post stages' chain and glare, the clipped variants, the section caps, custom shaders' and compiled routes' pipelines.

Kept in the first round although a first frame may not use them: the 37 context kernels of features that may be off (ambient occlusion, FXAA, occlusion culling, picks, ray casts, points, patches, translucency's sort and composites, splats). Each pass reads its pipeline directly, with no per-batch point to wait at, so deferring them needs a wait in each pass or a held tick; they are small modules beside the surface module. A proposal for a new item, below.

**Built.** The first round is what `createRenderContext` waits for; the later round starts at its end, after every first-round pipeline is made, so none competes with it (`gpu/laterPipelines.ts`). The round is owned by the context: a context made again starts its own (CS-1645, still planned, will make one after a lost device; nothing rebuilds the context today). A batch waits for every engine pipeline it is drawn or asked for with, in any pass of any view (`surfaceKeys.ts` `engineKeys`), in one place (`bundles.ts` `pipelineStates`, through `Pipelines.surfaceState`), asked once per draw bundle recorded and shared by every pass (`WorldRaster.pipelineStates`). While one is compiling, the batch is drawn in no pass, never with a stand-in, and every such batch a view shows (or whose shadows it does) is a gap (`World.ready` and `whenReady` say not ready), the ones only the translucent passes draw included (blended-only materials, as an opacity below 1 makes them, and translucent patch draws). Its world records again and wakes the engine once one it waits for settles. A shader swap (`swap: "whenReady"`) waits for them too. The waits stop only once every later pipeline was made. A later compile that fails is reported once through the engine's errors (kind "pipeline", naming the pipeline and the compiler's words, "the draws that need it are not drawn"), and its batches are drawn in no pass for good; they are no gap, as a broken texture set's aren't, so `World.ready` and `whenReady` resolve, and the error says why they're missing. A swap whose draws need a failed pipeline ends, as one whose shader fails does, and the content keeps what it had. A failure is reported a task after it, so a loss seen with it silences it: after a lost device nothing of the round is reported, the loss is. A later pipeline read before it is made, or after it failed, throws, naming it and which. No shader changed.

**Limits.** A batch already drawn that changes, in the later round's window, to a kind that needs a later pipeline (a material made translucent, instances added) is not drawn until that pipeline is made, as content that arrives later, and `whenReady` waits for it; a swap with `whenReady` waits instead. With a clip set that ghosts what it removes in any view during the window, every triangle batch (the globe's tiles among them) waits for the 12 translucent pipelines too: correct, but such a page loses the speed-up (left for later). After a later pipeline fails, every draw bundle recorded asks each batch again, for good: a cost only in that error state.

**Tests** (fake device, `heldDevice` in `test/fakeGpu.ts`): `test/engineCreateLater.test.ts` (create resolves with the later round held; a held batch is in no pass, then in every pass once its one pipeline is made while the rest still wait; a blended-only batch held is not ready and in no translucent pass, then ready and drawn; a swap waits; after a later failure the ticks render on with the lines in no pass and the square drawn, one "pipeline" error, `World.ready` true and nothing unhandled; a swap needing the failed pipeline ends even when it settles last; nothing is reported after a loss, and a context made again asks for its own round) and `test/engineCreateRound.test.ts` (the first round is asked for at once, the later one only after it). Mutations, each failing its test: the wait dropped; the swap's wait dropped; "every later pipeline settled" in place of "made" (the failure test and the failed-swap test); no gap for waiting batches; no wait in the translucent pass.

**Measurement, not finished.** The first-pixel mode serves one tree only (no `--roots`), so base and tip are two runs; the plain cold start compares them interleaved. The tip's first-pixel run 2026-12-01T19-29-06-020Z-mac-apple measured 0a63f012fb's parent, before the fix round (36 loads, every one showed content; most carry a "machine stayed busy" warning, so it is no result alone). Queued behind a busy machine: the base's first-pixel run (m-2026-12-01T19-23-40-788Z-fc80, from a base worktree at 70350ab142 under `.bench/base-CS-1711`), the interleaved cold start of base and this worktree (m-2026-12-01T19-23-42-809Z-bb55: it serves the tree as it is when it starts, so it measures the fixed tip) and a first-pixel run of the fixed tip (m-2026-12-01T20-55-20-997Z-9cc9). The item closes once they land and are compared; the Lab parity suites are the main session's on the replay.

**Proposals (new items).** (1) Defer the render context's kernels for features that are off at the first frame (ambient occlusion, FXAA, occlusion culling, picks, ray casts, points, patches, translucency's sort and composites, splats) behind a wait in each pass. (2) A question for the owner, not decided here: whether the engine needs a public "every pipeline made" signal beside `Engine.create` (internally `ctx.pipelines.laterSettled()`).

**Measured (orch-11, 2026-12-02).** The machine wasn't quiet: on the owner's word, the quiet bars were loosened for these runs (foreground CPU 0.35 per core, background CPU not counted, GPU 45%), excluding macOS's preemptible system work by hand. Ratios are tip against base, medians of three loads, so they read loosely.

- Plain cold start, base 70350ab142 and the tip interleaved in one run at the usual bars (run 2026-12-01T22-27-23-075Z-mac-apple, 18 of 20 loads valid): no clear change in the first frame (0.99 to 1.02) or the engine phase.
- Time to first pixel, base (run 2026-12-02T02-30-11-497Z-mac-apple) and tip 92ba7eb0a9 (run 2026-12-02T02-36-30-586Z-mac-apple), dev server and build, cold and warm: the first compile round takes about half as long, and the later round runs beside the content's loading; the engine and viewer setup is about a tenth shorter (0.72 to 0.97). The default sample's first pixel is unchanged (0.95 to 1.00).
- New York City buildings reads slower at the tip (first pixel 1.0 to 1.3), but the tip's loads each made a second ion round trip that the base's didn't, which is outside this change, and worker start took longer at the tip, which may be the later round competing with it. Three loads on a busy machine can't separate these. A quiet re-measure, once CS-1721 lands, would.

The owner's answers: CS-1717 (a public "every pipeline made" signal, built in CS-1719) and CS-1718 (the known limit stays, as written above).
