---
id: CS-1810
title: "Merge CS-1709: the world's b-rep draw path goes behind a seam, with packages/core/package.json's sideEffects list"
kind: decision
state: done
created: 2026-12-04
project: CS-191
decider: owner
answer: "A: Merge it (Recommended): it merges; the core entry loads 14 fewer modules, and b-reps come through their entry as before."
answered_at: 2026-12-05T03:36:02Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1709 into main? The world now reaches b-rep drawing through a seam, so @cesium/core's main entry loads 14 fewer modules (345 to 331) and a page that draws no b-rep loads none of the draw path. A page that draws b-reps imports `@cesium/core/brep` (or the caps entry), as before; the draw path installs itself when that entry loads. It comes to you because `packages/core/package.json`'s `sideEffects` list gains four paths (the draw path and the brep entry, in src and dist), so bundlers keep the install.

An Opus review found no Important: the seam can't race (the draw path is installed before a page has a form), the sideEffects list is exactly what bundlers need and checkBundle.mjs guards it in CI and before a release, and api/surface.txt is unchanged. Coldstart run 2026-12-04T22-12-55-110Z-mac-apple measured base and tip interleaved: marginal, no clear change in first-frame time. The Lab's parity results for tip and base were identical. The review's wording Minors are fixed (the changeset says 14 modules, for users). Train NNNN passed the type check and the full suite. Nothing widens trust or privilege.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges; the core entry loads 14 fewer modules, and b-reps come through their entry as before.
- B. B. Hold it: The core entry keeps loading the b-rep draw path on every page.

Recommended: A. Merge it. It is the startup cut CS-1708 A asked for, measured and reviewed, and the manifest change is the minimum a bundler needs.

If unanswered by 2026-12-07T12:00:00Z: B. Hold it.

## Answer

A, in the front matter.
