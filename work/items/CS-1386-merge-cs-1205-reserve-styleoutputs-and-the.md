---
id: CS-1386
title: Merge CS-1205, reserve StyleOutputs and the composition order of the style stage
kind: decision
state: dropped
reason: "Superseded by CS-1616, the same merge restated against CS-1205's tip after its merge round (2026-11-29); the owner answered there."
created: 2026-11-25
project: CS-10
decider: owner
---

## Question

Merge CS-1205 into main? StyleOutputs (color, opacity, show, size, offset) is a reserved set in a fixed composition order, room for the fragment-stage ones (color, opacity, size: 6 of 16 floats) is reserved between the engine's stages, and a test fails if the names or order change.

The reservation is enforced in packNamed: custom shaders' named values (and a FeatureStyle's color properties) now have 10 floats, not 16, and three vec3f no longer fit, with an error that names the value that found no slot; nothing in examples, bench or tests used more than 10. show and offset are read in the vertex stage and take no fragment floats. The generated WGSL writes only unreserved components (named1.zw), so the style stage can fill the rest later. Reviews: Sonnet, no Important; one pass of Minors. dyno lab customShader on the replay: 54 of 54 pass (run 2026-11-25T17-34-48-965Z-apple-metal-3; its one console error is the suite's deliberate broken-shader case). StyleOutputs stays internal; your open question (which outputs cross to the fragment stage, and when the name is exported; recommended: as built, exported with the first public change that needs it) doesn't block the merge. Handbook: the shading tab; styling-runtime.md section 11. Changeset: @cesium/core patch, saying a shader declaring 11 to 16 floats of named values now throws when it is constructed. No owner paths. Checked by the orchestrator on the replay a8651ec422 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; custom shaders then have 10 named floats.
- B. B. Hold it: Nothing merges; the style stage has no reserved room.

Recommended: A. Merge it. It meets the done-when, the Lab suite passes on the replay, and nothing in the repository used more than 10 floats.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
