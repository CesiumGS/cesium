---
id: CS-1152
title: "Dyno's overview compares like with like: GPU and CPU time per frame for both engines, and frame time labeled for what it is"
kind: work
state: done
created: 2026-11-23
project: CS-199
claimed_by: orch-11-CS-1152
---

> **Committed by the owner (2026-11-23).** Why: the overview's frame p95 isn't comparable across engines. In the nightly of 2026-11-23 (2026-11-23T07-16-05-418Z), 1.x's frame time is its CPU time (aec-design-site uncapped: frame p50 18.6 ms against CPU p50 18.2 ms), while 2.0's is the interval between presented frames, waiting on the GPU included. Only 2.0 records GPU time (`gpuP50`, from WebGPU timestamp queries). The owner expects 2.0's GPU time per frame to be well under 1.x's, but nothing measures 1.x's.

## Done when

- 1.x runs record GPU time per frame: from WebGL's timer query (`EXT_disjoint_timer_query_webgl2`), if a browser flag enables it in the runner's browser on this Mac's ANGLE-on-Metal path, stated either way; otherwise from a GPU-bound measurement both engines share, defined in the item's design note.
- A GPU-paced mode, measured the same way for both engines with no extension: each tick waits for the GPU to finish before the next (WebGPU's `onSubmittedWorkDone`, WebGL's fence with `clientWaitSync`), so the frame interval is the whole cost of a frame. The existing uncapped runs (`--disable-gpu-vsync`, `--disable-frame-rate-limit`) don't measure that: requestAnimationFrame doesn't wait for the GPU, so 1.x's interval tracks its CPU time, and 2.0's reads 1 ms while its GPU takes 22 ms (aec-design-site) until the queue backs up.
- The overview shows GPU time per frame and CPU time per frame side by side for both engines, measured the same way. Frame p95 is either defined identically for both engines, or labeled for what it is.
- The two odd 2.0 results in that run are explained: milk-truck-fleet's GPU p50 of 290 ms, and aec-design-site's frame p95 of 154 ms against a frame p50 of 1 ms.
- A quiet run with valid ion scenes (after CS-1127) shows the comparison, cited by run ID.

## Note (orch-11, 2026-11-25)

Merged as partial (the owner's CS-1216 answer A, main at 9f4ea4966c). What's left is done-when 5, a quiet ion run of the per-frame table after CS-1127 (merged in the same batch), so the item is planned again for that run; the claim is released.

## Note (orch-11-CS-1152, 2026-12-04)

Done-when 5 is met. Run `2026-12-04T23-16-15-224Z-mac-apple` (handle `m-2026-12-04T22-58-54-208Z-3a57`, started with `dyno measure start suite`, on main's code of 2026-12-04) measured five ion scenes in two orbits, the GPU-paced orbit and the vsync orbit: terrain-rainier, osm-philadelphia, google-manhattan, aec-design-site and nyc-buildings. The machine was quiet under the default bars (none loosened). All 84 runs are valid, with no warnings and none invalid, so CS-1127's token seeding works for these ion scenes in a headless run.

- **Both engines side by side.** Every scene and orbit has CPU per frame, GPU per frame and the frame interval for 1.147.0 and for 2.0, taken the same way. Both engines' GPU medians rest on hundreds of measured frames in each scene (`gpuSamples`), so neither engine is missing GPU time. The run also kept 1.146.0 as a third engine.
- **CPU per frame.** 2.0 is lower than 1.x in the geometric mean (7 scenes better, none worse), by roughly a third.
- **GPU per frame.** 2.0 reads higher than 1.x in google-manhattan and terrain-rainier (both orbits, about two times), about equal in nyc-buildings and aec-design-site's GPU-paced orbit, and lower in osm-philadelphia. This doesn't match the owner's expectation of 2.0 well under 1.x. Dyno takes no ratio between the two GPU timers, since 1.x's counts the gaps between commands and 2.0's doesn't (FRAME_TIMING.md), so read it as a question, not a result.
- **Frame interval p95.** In the GPU-paced orbit, where it is a frame's whole cost for both engines, 2.0 is higher than 1.x in terrain-rainier, google-manhattan and osm-philadelphia, and equal in aec-design-site and nyc-buildings. That is why Dyno's verdict for the run is `fail`: the frame-interval and hitch guardrails are broken in those scenes, while CPU per frame, time to settle and bytes until settled improved. In the vsync orbit the interval also reads higher for 2.0 in three scenes, which tells about whole display refreshes, not a frame's cost.
- **What the overview shows.** The run is the latest to measure both engines in an orbit, so the Overview's "Per frame, both engines" table reads it, with a scenario menu that opens on the GPU-paced orbit. No code changed.
