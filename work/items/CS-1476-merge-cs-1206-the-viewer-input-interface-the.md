---
id: CS-1476
title: Merge CS-1206, the viewer-input interface the styling runtime reads
kind: decision
state: done
created: 2026-11-27
project: CS-10
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; the styling runtime can then read its inputs."
answered_at: 2026-11-28T15:40:19.184Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1206 into main? A typed, internal viewer-input declaration (name, type, unit, rate, cadence, CPU or GPU side, with datums and units named) declares the camera, terrain heights and gradients, time, view scale and per-feature state columns, versioned with additive minors and refusal by name; terrain sampling runs on Jobs.

Terrain sampling is two chained jobs on Jobs (locate, then sample): the page sends the points once and a 16-byte-per-tile index, then only the surfaces the points use, once each, without normals; clip regions are tested on the worker with TerrainClips' own test; a tile that unloads between the two jobs reads missing. Heights are above the body's ellipsoid (WGS84 for the Earth), gradients in meters per meter east and north; a pole and a degenerate triangle read missing, matching the engine's height lookup. camera.position and time.seconds are CPU only (float64), since float32 can't hold them. GPU terrain inputs are refused until something supplies them. Reviews: Opus found 2 Importants (an unbounded copy on the main thread; a degenerate triangle reporting found with NaN), fixed; a scoped Opus check found no new Important. Minors left as notes: the tile index is rebuilt per call from the whole tree (no caller yet; a cache keyed by a tree version is a follow-up before one lands), job.cancel() without a signal leaves locate running, and two error paths are untested. Nothing is public: api/surface.txt unchanged; CS-102 takes the public form. Handbook: the architecture tab's 'What a style can read from the viewer', to move after CS-1324's 'The styling runtime' at merge. Merge note: CS-88 also changes BUILT_IN_JOB_TYPES and worker.ts (adjacent lines). Changeset: @cesium/core patch. No owner paths. Checked by the orchestrator on the replay 557a1b45fa (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; the styling runtime can then read its inputs.
- B. B. Hold it: Nothing merges; the runtime has no declared inputs.

Recommended: A. Merge it. It meets the done-when, terrain sampling runs on Jobs as you asked, and both Importants are closed.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
