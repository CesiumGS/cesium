---
id: CS-568
title: The lod parity page reads the tileset's selection policy where it lives now
kind: work
state: done
created: 2026-11-17
project: CS-195
claimed_by: orch-11-CS-568
touches: [parity/lod.ts]
---

The `lod` browser parity suite fails on the main branch, before it measures anything: "Cannot read properties of undefined (reading 'selectCasters')". `parity/lod.ts` (about line 381) reads the tileset's selection policy as `tileset.policy`, but the policy now lives at `tileset.state.policy` (`src/streaming/Tileset3D.ts`). Found by CS-200's executor on 2026-11-17, which patched that line in its working trees just to take its measurement, then reverted it. `AGENTS.md` asks for the parity suites whenever rendering changes, so every rendering item meets this until it's fixed.

## Done when

- `node bench/run.mjs lod` runs to the end on the main branch, reading the policy where `Tileset3D` keeps it, without casting through `unknown` to a field that no longer exists.
- A check fails if the page can't find the policy, rather than throwing partway through.
- The `lod` run ends with every row `ok`: the new Lab run 2026-12-05T22-18-46-854Z-apple-metal-3 (3 camera moves by 5 policies, 15 rows, no errors) stands as the evidence. This replaces matching CS-200's patched run 2026-11-17T02-17-54-440Z-apple-metal-3 (amended by orch-11, 2026-12-05: CS-200's record isn't kept; the new run's rows stand).
- Run on a server of the executor's own, never the owner's 5190 or 5199.

## Note (2026-12-05, CS-1649's design)

CS-1841 (Dyno records the tile pipeline, with a `tileset.policy` axis) needs this item: the policy axis needs L1′ to run. Its scope is unchanged. Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.

## Result

Main already read the policy at `tileset.state.policy` with no cast through `unknown` (CS-911), so what changed is the failure mode. `parity/lod.ts` now has one `selectionPolicy(tileset)` lookup. When the policy is missing it throws `PolicyNotFound`, and the per-row `catch` rethrows it, so the run stops at the first measurement with a named error. Other errors stay `error:` rows.

The Lab run 2026-12-05T22-18-46-854Z-apple-metal-3 went to the end with 15 rows, all `ok`. Against Stepwise, the three Budgeted settings with 18, 4 and 64 requests and the adaptive one settle in about 0.94 to 0.97 of its time on "jump in" and about 1.25 to 1.39 of its time on "zoom out" and "pan". The selected-tile counts are equal across policies in each move. Done-when line 3 was amended to take this run as the evidence, since CS-200's record isn't kept.

The Lab runner hang the executor hit (a page that throws leaves `dyno lab` and its gpu lock held) is CS-1397's: "dyno lab exits and cleans up when a harness's run rejects".
