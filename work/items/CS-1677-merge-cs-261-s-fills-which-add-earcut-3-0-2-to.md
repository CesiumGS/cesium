---
id: CS-1677
title: Merge CS-261's fills, which add earcut 3.0.2 to @cesium/core
kind: decision
state: done
created: 2026-11-30
project: CS-190
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green; V4 starts next."
answered_at: 2026-11-30T23:56:43Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-261's round 3 into main? It adds V3, polygon fills: rings with holes triangulated by earcut in a worker job, split for the antimeridian, a tangent plane at the poles, and subdivided to a chord tolerance so a fill follows the ellipsoid. It also fixes V2's review Minors, the stroke shader's arena reads now clamped first. earcut@3.0.2 (ISC, 6.9 KB minified) becomes a pinned dependency of @cesium/core, as you chose in the vector plan (Q3, 'A: add earcut'); it lands in the worker bundle only. The manifest and lockfile change is why this needs your word.

V1 and V2 are already on main. A Sonnet review of this round found no Important; its Minors (a 3 m polygon dropped as degenerate, a bundle marker for earcut, two comments) go first in the V4 round. The dependency checks the plan names passed: a frozen install, importBoundary, packedSet alone, and checkBundle. Nothing exported changes. Its gates run on the replay; its train follows your answer.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green; V4 starts next.
- B. B. Hold it: Fills and earcut stay on the branch.

Recommended: A. Merge it. It is the dependency you chose, pinned, licensed ISC, and kept to the worker.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
