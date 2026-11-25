---
id: CS-166
title: "The ×10 cliff bands: confirm shadow acne under the warp and fix it"
kind: work
state: planned
created: 2026-11-13
needs: [CS-1293]
project: CS-17
---

The ×10 cliff bands form a regular grid: shadow acne under the warp, not ridge shadows, skirts or stretched imagery. The plan lists the suspects (the shadow bias, the receiver normal) and the check to run.

It is also the Dyno harness's second acceptance case (`docs/superpowers/plans/2026-11-13-dyno-dev-harness.md`, section 10B): run it as a Dyno study, with image checks on the ×1, ×4 and ×10 Zermatt scenes and a sweep of the normal offset and slope bias against shadows off, once CS-397 (image checks for development scenes) and CS-405 (the Studies page) land. It needs development-only shadow tuning knobs and a cascade-tint debug view, which are this item's own engine work. If the fix can't wait for those, fix it first and record the study from the same settings afterwards.

## Plan

`docs/superpowers/plans/2026-11-12-transform-graph.md`, its milestone table.

## The study's settings (2026-11-24)

The study form waits for CS-397 (image checks for development scenes) and CS-405 (the Studies page). Until then the check ran as Dyno sweeps with reference images, from these settings, so the study can be recorded from them:

- **Scene:** `vex-x10-zermatt` (`bench/suite/catalog/dev.json`): the vertical-exaggeration example, `view=zermatt-close`, shadows on, crop `cliff` = [0.32, 0.18, 0.7, 0.62]. ×1 and ×4 are the same scene with `param.x`.
- **Knobs** (development only, `packages/core/src/scene/shadowTuning.ts`): `tune.shadow.normalOffsetTexels` (default 2), `tune.shadow.offsetNormal` (`geometric` or `drawn`), `tune.shadow.depthBias` (default -2) and `tune.shadow.slopeBias` (default -1.5). The view `debug=cascade` tints shading by cascade.
- **Run A, the fix candidate:** `dyno measure start suite --scenes vex-x10-zermatt --reps 1 --sweep param.x=1,4,10 --sweep tune.shadow.offsetNormal=geometric,drawn --reference view.shadows=false --reference-reps 2`.
- **Run B, the bias sweep** (not run: canceled before it started, while the machine stayed above Dyno's quiet threshold; run D took its place) (offset along the geometric normal): `--sweep-file` with axes `param.x` [1, 10], `tune.shadow.normalOffsetTexels` [0, 1, 2, 4, 8] and `tune.shadow.slopeBias` [-0.5, -1.5, -3, -6]; points at ×10: offsets 0, 1, 2, 4, 8 at slope -1.5, and slopes -0.5, -3, -6 at offset 2; at ×1: offset 0 and 8 at slope -1.5, slope -6 at offset 2. Reference `view.shadows=false`, 2 repetitions.
- **Run C, the drawn normal against the geometric one** (not run: canceled before it started; run A answers its question): `--sweep param.x=1,4,10 --sweep tune.shadow.offsetNormal=geometric,drawn --reference tune.shadow.offsetNormal=geometric --reference-reps 3`.
- **Primary metric:** `pixelDiffShare.cliff` (the share of the crop's pixels whose linear luminance changes by more than 0.1), against the reference's noise floor. The guardrail is ×1 and ×4: within noise of `geometric`.
- **Run D, acne or skirts:** at ×10 only, `--sweep-file` with axes `tune.shadow.normalOffsetTexels` [0, 2, 8] and `tune.shadow.skirtCasters` [true, false]; points: offsets 0, 2 and 8 with skirts, and offset 2 without. Reference `view.shadows=false`, 2 repetitions.
- **Run E, skirts out against skirts in, both on this branch:** `--sweep param.x=1,4,10 --sweep tune.shadow.skirtCasters=true,false --reference tune.shadow.skirtCasters=true --reference-reps 3`.

## What the runs found (2026-11-24)

- `2026-11-24T16-54-11-839Z-mac-apple` (run A): the drawn offset normal leaves the bands, only softer. Not the receiver's normal.
- `2026-11-24T19-47-08-087Z-mac-apple` (run D): the bands are as strong with no offset as with 2 texels, and are gone with 8 texels, or with skirts left out of the cascades. They are shadows of terrain skirts, which the height profile lifts with the terrain, about ten times as deep at ×10, just inside a steep wall.
- `2026-11-24T20-13-51-689Z-mac-apple` (run E, two settings of this branch): leaving skirts out changes a small share of the image at ×1 and ×4 and a few percent at ×10, all beyond the reference's floor (its captures agreed exactly). At ×4 it cuts a lit, straight-edged wedge into a large cast shadow, which looks like sunlight through a crack the skirts sealed.
- The crop's difference from shadows off doesn't show the bands: it is dominated by exposure (the image with shadows off meters differently). Judge the bands by eye, or by the difference between two shadowed settings.
- Run `2026-11-24T15-51-29-445Z-mac-apple` is void: four of its runs settled before the example added its tilesets (fixed here: the settle rule waits for the scene's tilesets).

## Note (orch-11, 2026-11-25)

Merged as partial (the owner's CS-1387 answer A). The rest waits on CS-1293, the owner's choice of skirt fix after the spike CS-1292, so the item is planned again and needs it; the claim is released.
