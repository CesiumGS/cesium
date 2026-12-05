---
id: CS-1780
title: 'Merge CS-1740: the Viewer warns once per failed tileset, with a new "tileset" content role'
kind: decision
state: done
created: 2026-12-04
project: CS-199
decider: owner
answer: "A: Merge it (Recommended): it merges; ContentRole gains \"tileset\", and Viewer.addTileset warns once per failed reference load with its own reason."
answered_at: 2026-12-05T01:00:33Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1740 into main? Gallery examples that load ion assets themselves (vertical-exaggeration, transform-graph, clip-effects' buildings, frames-explorer) now show why a load failed through the Viewer's warning, with its role and reason, naming no URL, asset ID or token. To do that, the experimental `ContentRole` type in @cesium/ui gains a "tileset" role, and `Viewer.addTileset` warns once per failed tileset reference with that failure's own reason (your "One per failure", 2026-12-04), while the other roles keep warning once per role. It comes to you because it widens a public, if experimental, type. api/surface.txt doesn't change, since the type's name and kind are unchanged.

A Sonnet review found one Important (examples showed the first failure's reason, not the current one); it was fixed, then changed to one warning per failed tileset on your answer, and two scoped re-reviews found no Important. The warning text comes from the failure kind, never from error text, and a canary test shows no URL, asset ID or token reaches it. The list of warnings grows only with a person's retry or each tileset an app adds, and clears with setFrameData. Clip-effects' own terrain and imagery loads and the live invalid-token check moved to CS-1750 (your host-supplied ion loader). Dyno already retries the public asset with the evaluation token (CS-1713). Train LLLL passed with this branch: the type check, the full suite and the data tests, apart from two load flakes that pass alone and a dish-tracks data test that fails on main too. Nothing widens trust or privilege.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges; ContentRole gains "tileset", and Viewer.addTileset warns once per failed reference load with its own reason.
- B. B. Merge without the new role: A round drops the "tileset" role; the examples keep their own notes and the Viewer stays silent on a failed addTileset.
- C. C. Hold it: Examples that load ion assets themselves keep failing silently on a refused token.

Recommended: A. Merge it. It is what your "warn and fall back" and "One per failure" answers ask for, the role is additive on an experimental type, and the reviews found nothing open.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

A, in the front matter. CS-1740 merges after its train.
