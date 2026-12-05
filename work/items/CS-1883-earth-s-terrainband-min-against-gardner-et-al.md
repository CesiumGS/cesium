---
id: CS-1883
title: "Earth's terrainBand.min against Gardner et al. 2014's deepest sounding: keep −11,000 m, or deepen?"
kind: decision
state: done
created: 2026-12-05
project: CS-12
decider: owner
answer: "C: keep, read the paper first: keep −11,000 m for now, and file an item to read Gardner's full text for its reference surface before deciding"
answered_at: 2026-12-05T08:52:38Z
answered_via: question-tool
answered_by: owner
---

## Question

Raised by CS-1568's executor (the occluder floor's chord term on a sphere). Earth's `terrainBand.min` in `packages/core/src/scene/Body.ts` is −11,000 m, an exported default, and the horizon occluder's floor (CS-90, after CS-1532 A) claims to be sound by construction against it. Gardner et al. 2014's deepest Challenger Deep sounding, at its 95% limit, lies 25 m above −11,000 m if the depth is measured from mean sea level, and 9 m below it if measured from the ellipsoid. The paper's abstract doesn't say which surface, and the executor couldn't fetch the full text. hitld rights who: owner (public commitment, since the default is exported); hitld precedent match: no candidates.

## Options and recommendation

- A: keep −11,000 m and accept a possible 9 m shortfall that no stated bound covers, if the depth is from the ellipsoid.
- B (the executor's recommendation): deepen to −11,100 m, which covers Gardner's 95% limit under either surface with at least 90 m to spare, at the cost of 100 m more looseness in horizon culling before a walk settles (1 km under a ×10 map, against the floor's 11 km and 110 km now). A one-line change in `Body.ts` plus the margin sentences there and in the handbook's architecture tab.
- C: keep −11,000 m and file an item to read Gardner's full text for its reference surface first.

## Answer

The owner chose C through the question tool on 2026-12-05. CS-1884 reads the paper and brings the choice between A and B back if the depth turns out to be measured from the ellipsoid.
