---
id: CS-1568
title: The occluder floor's chord term on a sphere, with tests for obtuse triangles and a cited second depth source
kind: work
state: done
created: 2026-11-29
project: CS-12
needs: [CS-90]
claimed_by: orch-11-CS-1568
---

> **Proposal** (CS-686). Source: CS-90's sixth round's scoped check, relayed by orch-11 on 2026-11-29. CS-90's floor follows CS-1532 A (a sound floor), and the owner kept Earth's floor at −11 km. Why now: the floor claims to be sound by construction. Size: small. Decider: the executor.

The floor's chord term uses a flat triangle's circumradius, edge / √3. For vertices on a sphere the true angle is asin(2·sin(edge/2)/√3), which is larger. The 1.1 margin covers that only up to an edge of about 1.85 rad (106°); beyond that, the floor can sit above a triangle's lowest point. Real grids don't reach it, since the coarsest drawn tile has edges of 3/32 rad.

## Done when

- The chord term computes the sphere's angle, applies the margin, and clamps at π/2.
- Tests cover acute, right and obtuse triangles and an edge past the clamp, and removing the clamp or the `max(0, …)` fails them.
- The Challenger Deep depth behind the −11 km floor is cited from a published source, with a second source compared. The handbook states the floor's margin against the cited figure, rather than "about 100 m below".

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging proposals: "Commit all four (Recommended)".
