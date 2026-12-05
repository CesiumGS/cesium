---
id: CS-1822
title: "Which geodesic does cesium-runtime compute?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Both, Karney default (Recommended): Karney's method by default, Vincenty's selectable per source or call for exact 1.x parity, with a test stating where they differ"
answered_at: 2026-12-05T07:26:40Z
answered_via: question-tool
answered_by: owner
---

## Question

The transcoder needs geodesics and rhumb lines. 1.x uses Vincenty's method; 2.0's measurements use Karney's. (11.2) Source: `docs/design/cesium-runtime-shared-math.md` (CS-1783, on main), section 11.

## Options

- A. Karney's algorithm (geographiclib-rs after review, else a port).
- B. A port of 1.x's Vincenty method.
- C. No geodesics yet.

## Answer (the owner, 2026-12-05)

Asked first: "We probably need to match vincenty, what’s the difference between the two algorithms? Is one more accurate? Maybe we can have both with an option". Told that Vincenty iterates to about half a millimeter but can fail near antipodal points, while Karney converges everywhere to about 15 nanometers, and the two agree to well under a millimeter for ordinary distances, the owner chose "Both, Karney default (Recommended)".
