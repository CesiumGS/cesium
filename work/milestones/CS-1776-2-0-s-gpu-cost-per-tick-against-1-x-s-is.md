---
id: CS-1776
title: 2.0's GPU cost per tick against 1.x's is explained
kind: milestone
state: planned
created: 2026-12-04
project: CS-198
outcome: Where 2.0's GPU-paced tick costs more than 1.x's on the same scene, the cause is known, measured in Dyno, and either fixed or filed.
done_when:
  - "c1: For each scene where 2.0\'s GPU-paced tick costs more than 1.x\'s (terrain-rainier, google-manhattan and osm-philadelphia in run 2026-12-04T23-16-15-224Z-mac-apple; melbourne, nyc-buildings and bim-design-model before), the gap is explained with Dyno run IDs, and each cause is fixed with a before-and-after GPU-paced run or filed as its own item."
constraints: [CS-1177 c1]
check: "study CS-1177\'s report: each scene\'s gap explained, with its run IDs, and each cause fixed or filed"
---

## Done when

Shaped on 2026-12-04 from CS-1177's done-when.

## Notes

Filed on 2026-12-04. CS-1152's ion run found 2.0's CPU time per tick about a third below 1.x's, but its GPU-paced tick above 1.x's in three ion scenes, against the owner's expectation. Asked when CS-1177 should run, the owner chose "Move CS-1177 to alpha.1". This milestone holds it in alpha.1, and CS-530 needs it.
