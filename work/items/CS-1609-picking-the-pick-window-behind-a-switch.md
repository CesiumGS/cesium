---
id: CS-1609
title: "Picking: the pick window behind a switch, measured in Dyno"
kind: work
state: done
created: 2026-11-29
project: CS-191
needs: [CS-1608, CS-1667]
claimed_by: orch-11-CS-1609
---

> **Planned** from CS-1503's design (merged 2026-11-29, CS-1603 A), its plan's step 4a, filed one item per step as the owner chose (CS-1578). The design is `docs/design/pick-query-service.md`, "The plan". File and line references are from main at the design's merge.

## Done when

- First, a design check of this step against the code as it stands when the step starts, with the notes below as its inputs; anything the check finds that changes the step's scope comes back before code.
- The pick window, redrawn on demand, runs behind a switch, and Dyno measures it against today's full-screen ID target (CS-1500): a pick's latency and the per-tick cost.

## Notes

- Arm B stops writing `featureId.msaa`.
- The depth-space gate: its invariants, its compare under reverse-Z, and a single-sample depth texture.
- The slot-only atomic min on overflow.
- The shared-edge row on rays only.
- Drill peels past the gate.
- The arms: hidden, a 16-peel drill and a 256-pixel rectangle.
- If the gate fails, it files a decision that 4b needs.

## Design check (2026-12-05, orch-11-CS-1609)

The check ran against main at `8c263587b1`, with the notes above as its inputs, and its fix round re-read every cited line at main `6469834f69`. Between the two, none of the cited engine files changed (`RenderContext.ts`, `ShaderCache.ts`, `render/world/bundles.ts`, `render/world/surfaceKeys.ts`, `render/view/picks.ts`, `render/view/viewFrame.ts`, `render/post/chain.ts`, `vector/StrokeCuller.ts`, `globe/Globe.ts`); `render/view/renderTick.ts` and `docs/design/pick-query-service.md` did, and their lines below are at `6469834f69`. Engine paths are under `packages/core/src`. The step's scope is larger than the plan's row for 4a says, so no code was written; the finding goes back first, as the first done-when bullet asks. The split and its scope are the owner's (the question at the end).

### What holds

- CS-1608 and CS-1667 are done: `encodePicks` queues requests and `render` encodes them; the window has its own view block (`pickViewBindGroup`, `scene/RenderContext.ts:926-933`).
- The window today is `PICK_SIZE` (3 pixels), `rgba32uint` (draw, feature, triangle, instance) plus `rgba32float` (domain), plus `depth32float`, single sample. Those two targets use the 32 bytes a sample the design counts on.
- `pickFs` writes the draw and the global feature word, so a window-only pick can build today's word from the window's sample, and the CPU's first-ID map keeps working until 4b.
- Reverse-Z holds: the depth clears to 0 and the pick pipelines compare `"greater"` (`scene/RenderContext.ts:1692-1696`). The surface vertex stage's position is `@invariant`, so a second draw's depth can be bit-identical to the first's.
- **Custom shaders already have pick pipelines for triangle draws.** The six `pickSurface*` keys are in `SURFACE_KEYS` (`scene/RenderContext.ts:289-294`); `ShaderCache.compile` makes every `SURFACE_KEYS` entry for a shader (`scene/ShaderCache.ts:133`); a custom shader's pipelines come from `surfaceBuilder` (`scene/RenderContext.ts:2316`), whose pick entries build `pickPipeline` over the shader's linked module and its own opaque layout (`:2232-2249`, `:2306-2315`); and the pick bundle looks each batch's key up in the shader cache first (`render/world/bundles.ts:926-955`). So for triangle draws the window already runs the tick's linked shader, with its discards. What remains is a pick parity test for a custom shader, and a check of the bindings the gate adds to custom-shader layouts (both placed in the pieces below).

### What changes the scope

1. **The window doesn't draw everything the full-screen target holds.** `recordedIn(..., "pick")` (`render/world/surfaceKeys.ts:112-155`) leaves out stroke sets (`strokeBatch`, `:102`, `:118-120`), blended batches (`:128-136`), lines (`:146`), and points and billboards (`:149`). The splat and section-cap pipelines and the opaque pass's strokes write IDs and have no window variant. Today those picks come from the full-screen target. With the switch on, B would pick fewer things than A and cost less, so a measurement of B against A would be unfair, and 4b couldn't remove the target. The window needs a pick pipeline for each of these draw kinds, each with its own parity check against the target. Blended draws must use pick variants on the opaque layout (`pickPipeline`'s default, `scene/RenderContext.ts:1674`), not their translucent pipelines' layout, which is already at the base tier's 8 storage buffers (item 3).
2. **The write mask is fixed when the render context is made; the ID reader is per tick.** The pipelines that write the `rg16uint` target are the opaque pipelines (`scene/RenderContext.ts:1549`, which custom shaders' opaque keys share), splats (`:2394`), caps (`:2875`) and strokes (`vector/StrokeCuller.ts:270`). A post stage that declares `reads: ["ids"]` binds that target (`render/post/chain.ts:274`), and stages come and go per tick. The choices:
   - **Masked and unmasked pipeline sets, chosen per tick.** Every pipeline above twice (custom shaders' opaque keys included), and the world bundle bakes its pipelines (`render/world/bundles.ts:678-718`), so a reader's arrival re-records it. 4b removes the target, so the second set is thrown away.
   - **With the switch on, ID-reading stages are unsupported, silently.** Costs nothing, but such a stage reads cleared or stale IDs with no sign.
   - **ID-reading stages refuse to attach while the switch is on** (an error naming the switch). Costs one check; the switch is internal and off by default, and it is fixed before any stage can attach.

   The check recommends the third: it is the second made explicit, and it costs nothing that 4b throws away. It is cheap to undo (an internal switch, off by default), and 4a-1 can take another if the owner says so.
3. **The base tier's storage-buffer headroom is zero after the candidate buffer.** The opaque layout's fragment stage sees 7 of the base tier's 8 storage buffers: three in the view group (`aoWords`, clips and lights: `scene/RenderContext.ts:1098`, `:1109`, `:1111`) and four in the draw group (records, vertices, materials and clip boxes: `:1166`, `:1169`, `:1170`, `:1171`). The translucent layout is already at 8 (the comment at `:1106-1108`). So the gated draw's counter, slot minimum and 16 records share one storage buffer, the opaque layout's eighth, and no other fragment-stage storage binding fits in a pick variant. The first draw's depth, as a texture, adds one sampled texture to every pick variant's layout, custom shaders' included (`:2306-2315`), whose sampled textures already run close to the base tier's 16 (`docs/design/gpu-limits-and-capacities.md:265-275`). The two bindings go in a pick-only view layout, not the shared `viewLayout`, or every pipeline pays for them.
4. **The recording path bakes the bindings.** The pick bundle (`render/world/bundles.ts:363-375`) is recorded once per world bundle, with group 0 set to `pickViewBindGroup` (`:711-718`); a bundle bakes its pipelines and bind groups. So the candidate buffer and the first draw's depth texture belong in a pick-gate view bind group made once, over pooled resources at the window's largest size, the way `pickViewBindGroup` is made at context creation (`scene/RenderContext.ts:926-933`). The gated draw and the hidden draw each record their own bundle kind beside `"pick"`, with that group and their own pipelines. A resource that is replaced (a resized target, a drill layer's own texture) would force the bundles to be re-recorded, so drill layers reuse the pooled ones.
5. **Discarding the ID target needs a stated invariant.** With the switch on, the opaque pass stores nothing in `featureId.msaa` (`storeOp: "discard"`), so the old pick pass must never run: nothing dispatches `PICK_PASS` (`render/view/picks.ts:178`, its dispatch at `:303-310`) or binds `frame.idsView` (`:298`). Every pick goes through the window: the pick-only tick for an idle view (`render/view/renderTick.ts:245-247`), which today reads what the last tick left in the ID target (`render/view/viewFrame.ts:345-348`), and the picks that consult Globe's stand-in for translucent terrain (`render/view/picks.ts:421`, `globe/Globe.ts:538`), whose ground the window draws itself. A fake-GPU test holds it: with the switch on, no pick kind encodes a `"pick"` compute pass or binds the ID target.
6. **Dyno has no pick scene or `pickMs`.** The suite's metrics and scenes are in `bench/suite` (`schema.ts`, `suite.ts`, `exampleDriver.ts`, `catalog/*.json`, `scorecard.mjs`, `report.mjs`, the views); a new instrument touches all of them, plus a synthetic large-table tileset and a dense city scene. Arms A and B need two engines, since the switch is fixed at context creation. Dyno already sets such knobs: an engine variant's `tune.` settings that the engine reads when it makes its pipelines are applied before `Engine.create` (the `caster` phase: `bench/suite/settings.mjs:200-202`, `bench/suite/exampleDriver.ts:156-166`), so arm B is a setup such as `2.0+tune.pick.window=true`, with its own engine. `tune.` applies to example scenes only today (`bench/suite/schema.ts:259`), and the catalog suite's engine applies none (`bench/suite/suite.ts:643`), so the pick scene is an example scene or the suite learns the same phase.
7. **Overflow.** The slot-only atomic minimum doesn't record the lowest slot's fragment past 16 candidates. The check's call, for the owner to overrule: the CPU takes the lowest recorded slot, and past 16 candidates the ties follow raster order, documented; a third gated draw costs a draw per pick for a rare case. What that means for the 4-ulp rule (`docs/design/pick-query-service.md:259`): raster order decides which 16 are recorded, so the rule holds among the recorded candidates only. The answer is within the gate of the nearest depth, but a lower slot, or the nearest fragment itself, can be among those not recorded, and since the gate may be wider than 4 ulps, a recorded winner can be farther than 4 ulps from the nearest. The counter (above 16) and the slot minimum (lower than any recorded slot) tell the CPU it happened; 4a-2 keeps that in the raw hit, so tests and the measurement can count it.
8. **Drill peels.** A peel's floor must be the gate's far edge, not the last layer's depth, or a coplanar second feature is skipped. Each peel is one more window pass with its own depth floor; 16 peels are 16 passes plus gates.

GPU safety, for 4a-2: the counter's index is clamped before the write (`idx < MAX_PICK_CANDIDATES`, 16, a constant), so no write lands past the records; every loop over the records, in a shader or the CPU's reader, is bounded by that constant with an early `break`, never by the counter's value; the kernels' Metal output is read with `scripts/dumpMsl.mjs` before their first browser run.

### Proposed pieces (for the owner; the main session files them)

| Piece | What | Needs | Handbook tab | Tests beyond fake-GPU unit tests |
| --- | --- | --- | --- | --- |
| 4a-1 | The switch (a context-time internal flag); the ID-reader choice (item 2); the `rg16uint` write mask and `storeOp: "discard"` under item 5's invariant; the window as the source of every point and position pick; window pipelines for lines, points, billboards, stroke sets, the opaque pass's strokes, splats and blended draws; a pick parity test for a custom shader. Done when every new window variant goes through the per-draw constants, draw arguments and geometry submission seams (`test/seams.test.ts`), and says whether its keys join `SURFACE_KEYS` (made for every custom shader, `scene/ShaderCache.ts:133`) or are made on a first pick | None (CS-1608 and CS-1667 are done) | Tile selection, "Picking a feature" (`handbook/src/tabs/selection.tsx:1387`) | The invariant test (item 5); Lab parity under the `gpu` lock, per draw kind |
| 4a-2 | The depth-space gate; the one-buffer candidate list in the pick-only view layout (items 3 and 4), in every window variant, custom shaders' included; the tie rule on the CPU, shared with rays; the overflow rule (item 7); the hidden draw. The layout-budget test builds the pick variants' layouts, a metadata shader's and a two-texture shader's included | 4a-1, since the candidate binding must exist in every window variant | Tile selection, "Picking a feature" | A fake-GPU test of the candidate record (48 bytes, counter clamp, overflow); `dumpMsl` of the gate; Lab parity under the `gpu` lock for coplanar features |
| 4a-3 | Drill peels past the gate (item 8) and rectangle windows, reusing the pooled resources | 4a-2 | Tile selection, "Picking a feature" | Fake-GPU tests of a peel past a coplanar second feature and of a 256-pixel window; Lab parity under the `gpu` lock |
| 4a-4 | Dyno's pick scene and `pickMs` (item 6), the `tune.` phase for the switch, and arm A (today's path) | None | Dyno (`handbook/src/tabs/dyno.tsx`) | The suite's own tests for the new metric; arm A's run on a quiet machine under the `benchmark` lock |
| 4a-5 | Arms B, B with the hidden draw, a 16-peel drill and a 256-pixel rectangle; the gate's verdict; the default of `PickOptions.reportHidden` and whether a hover picker skips the hidden draw (`docs/design/pick-query-service.md:77`, `:286`); if the gate fails, the decision item 4b needs | 4a-1, 4a-2, 4a-3, 4a-4 | Tile selection, "Picking a feature" (the verdict and the default) | Each arm on a quiet machine under the `benchmark` lock; Lab parity for the switch's rendering change |

What follows from the split:

- **CS-1610** (step 4b) has `needs: [CS-1609]`. It should need 4a-5 instead, plus the decision item 4a-5 files if the gate fails.
- **CS-1609 itself** closes as the design-check item when the pieces are filed: its first done-when bullet is this check, and its second (the window behind a switch, measured) is 4a-5's. Work items take a project, not a work item, as their parent, so the pieces go under CS-191 beside it rather than under it.
- **CS-1612** (step 6, rectangle and drill picks in the host API) builds on 4a-3's peels and windows; its needs (CS-1610, CS-1611) already reach 4a-3 through 4a-5.

### Question for the owner: how is step 4a carried out?

`hitld rights who` on it: the owner's (blast radius: it spans rendering's draw kinds and Dyno's suite, and repoints CS-1610). `hitld precedent match`: no candidates.

1. **Five pieces, as above.** Cost: five items and five merges, with 4a-1 to 4a-3 in a chain. Arm A (4a-4) can start now.
2. **One long round under CS-1609.** Cost: one diff across several GPU domains (seven draw kinds, the gate and its candidate list, peels, and Dyno's instrument) that no single review can check, with every parity check in one round.
3. **A narrower window:** triangle draws only, with a depth-only path for lines, points, billboards, strokes and splats. Cost: depth alone can't name which draw was hit, so 4b would still need an ID target for those kinds, against the design's aim that the window be the only ID pass (`docs/design/pick-query-service.md:69`), and arm B would still write or skip IDs that arm A writes, so the A/B measurement would be unfair.

Recommended: 1. Each piece is one GPU domain with its own parity check and a reviewable diff, and the measurement's arm A starts at once.

## Result (2026-12-05)

Closed as the design-check item, per the owner's answer to CS-1893 (option 1: five pieces). The work continues as CS-1919 to CS-1923 (picking 4a-1 to 4a-5); CS-1610 now needs CS-1923.
