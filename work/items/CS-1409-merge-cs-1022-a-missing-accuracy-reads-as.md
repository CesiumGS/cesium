---
id: CS-1409
title: Merge CS-1022, a missing accuracy reads as unstated, and a time-dependent operation with no epoch says so
kind: decision
state: done
created: 2026-11-25
project: CS-196
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; accuracy reads as declared everywhere."
answered_at: 2026-11-25T23:45:06.926Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1022 into main? Accuracy is declared, never inferred: an affine node, a heightOffset or a host resolver that states no accuracy reads as unstated (not 0 m) through every route, query and readout, the engine's own identity and copied edges declare 0 m, and a time-dependent operation with no epoch says its time-dependent part is left out.

Following your answers to CS-1016, CS-1017, CS-1322 (declared, never inferred), CS-1323 (per descriptor), N1 (affine() and AffineEdge take an optional accuracy) and heightOffset (unstated). measureIn gives Infinity through an unstated node; nodeResolver says 'not bounded' and names the node; combineRayAnswers states meters only when every part states one, naming each unstated target once; switch frames are unstated if any non-identity choice is; liveEdge reads its edge's own accuracy. Every affine edge the engine builds declares 0 m (routeBridge, pickIn's camera-route copies and view placement, graphOfFrames' identityEdge, routeCases), so camera, tiles, globe and pick routes are unchanged. Reviews: an Opus review and three fix rounds; under the patch-chain guard the second check's two new Importants (N1, N2) went to you and were closed as you answered; the last scoped check found no new Important, and a last pass fixed its Minors, including the transform-graph example passing the frames' accuracy and a load-sensitive test (curvilinearViewVariants) now settling on the world's own state. Mutations killed for each new test; tsc --build and tsc -p . pass; test:data passed apart from two timeouts at load 145 to 200 that pass with their own timeouts raised (frameCatalog 120 s, dish-tracks 60 s). Public types: optional fields only (affine()'s and AffineEdge's accuracy, TransformDescriptor.accuracy, HeightOffsetOptions.accuracy); api/surface.txt unchanged. Behavior change for users: a host's affine node, heightOffset or resolver that states nothing now reads unstated where it read exact; the changesets say so. Handbook: the transform graph and georeference tabs. Checked by the orchestrator on the replay 5bfc30d806 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; accuracy reads as declared everywhere.
- B. B. Hold it: Nothing merges; undeclared accuracy keeps reading as exact in the graph and as the largest figure in combined rays.

Recommended: A. Merge it. It carries your answers through every route, every finding is closed, and the engine's own routes are unchanged.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
