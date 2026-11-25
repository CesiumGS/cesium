---
id: CS-1404
title: Merge CS-431, the camera chain's layers checked against what each may know
kind: decision
state: done
created: 2026-11-25
project: CS-437
decider: owner
answer: "A. A. Merge it: It joins the next batch; new layer leaks then fail the test, and the list shrinks as CS-102's moves land."
answered_at: 2026-11-25T21:14:08.608Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-431 into main? A ratchet test checks each camera-chain layer's imports and exported signatures against what it may know, lists today's breaches with a move and what each breaks, fails on a new one and on a listed one that's gone; the GPU renderer's one leak is removed.

test/layerKnowledge.test.ts covers the GPU renderer, scene core, camera layer, animation core, frame resolver, frames module and the application. It follows named, default and namespace imports and star re-exports (three hops), reads exported signatures, and places every folder (a new folder fails until it is placed or listed outside the chain with a reason). Its stated blind spot is a name used only in a body (the renderer's clipTable.ts reads a clip set's reference frame name), listed for the API review. The one code change: render/view/clipTable.ts no longer imports FrameUnavailableError (both branches gave the same message). The listed moves went to the chief of staff for CS-102 as your decisions (FrameKey and FrameResolver to PlaceKey and PlaceResolver with aliases; TransformFrameKey to TransformPlace; Engine as the table's host; the rig presets' side) and work items. Reviews: Sonnet, no Important; one pass of Minors. Handbook: the cameras tab, 'in its imports and signatures'. Changeset: @cesium/core patch. No owner paths. Checked by the orchestrator on the replay c4a69d88e9 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; new layer leaks then fail the test, and the list shrinks as CS-102's moves land.
- B. B. Hold it: Nothing merges; layer leaks stay unchecked.

Recommended: A. Merge it. It meets the done-when with a test that fails on a new leak, its review found no Important, and it moves no public name.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
