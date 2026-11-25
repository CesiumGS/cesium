---
id: CS-1428
title: Merge CS-88, one-off engine loads onto Jobs
kind: decision
state: done
created: 2026-11-25
project: CS-12
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; CS-1049's ownership-tree item then moves these loads under their owners."
answered_at: 2026-11-25T23:51:55.334Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-88 into main? The glare kernel, star maps and sky packs load through Jobs behind visible content, a download no longer holds a CPU slot, and each load is canceled when the engine is destroyed or a newer star map or sky pack replaces it.

The three loads go through an internal Engine.backgroundLoad (narrowed to the three kinds) at BACKGROUND_PRIORITY, defined beside Budgeted's bands: after every visible band except an occluded request more than about 4e12 m away. A star map and a sky pack are an io fetch job and a CPU decode job after it, so a stalled download can't block visible CPU work on a two-core machine (tested with a one-worker pool); the glare kernel stays one CPU job. One engine-wide AbortController, combined with each load's signal through AbortSignal.any, cancels them on destroy; a replaced star map is canceled. This is the owner's Jobs priority: the work moves onto Jobs now rather than later. Reviews: Opus found no Important; one pass of Minors (the io/CPU split, constants, wording, a narrower type); a Sonnet scoped check of that pass found no new Important (one Minor left: no test asserts the transfer list, so a copy would pass). Its review's four notes on ownership (adopt the signal tree, GlareKernels owns its loads, retire the hand-kept controllers, calls after dispose) are placed in CS-1049's design and carried by its ownership-tree item. Merge note: CS-145 edits the old 'stars' block in io/worker.ts that this replaces; whichever lands second puts CS-145's requireOk(response, 'star map') in starMapFetch. Mutations: 11, all killed; tsc --build, tsc -p ., the build and checkBundle pass. Handbook: the architecture tab says which loads run on Jobs; DESIGN.md's row is dated. Changeset: @cesium/core patch. No owner paths. A later gate round moved backgroundLoad off Engine onto the engine's internal scene data, so the thread protocol table needs no kind for it. Merge order: CS-145, then CS-88 (both change atmosphere/skyPack.ts and io/worker.ts), then CS-808. Checked by the orchestrator on the replay cdf2f8c525 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; CS-1049's ownership-tree item then moves these loads under their owners.
- B. B. Hold it: Nothing merges; the three loads stay on the main thread's own requests, unqueued and uncanceled.

Recommended: A. Merge it. It meets the done-when, is the Jobs work you moved up, and its review and scoped check found no Important.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
