---
id: CS-1884
title: Find the reference surface of Gardner et al. 2014's Challenger Deep depth, and check Earth's −11,000 m floor against it
kind: work
state: planned
created: 2026-12-05
project: CS-12
needs: [CS-1568]
---

From the owner's answer on CS-1883 (C: keep −11,000 m, read the paper first). Earth's `terrainBand.min` in `packages/core/src/scene/Body.ts` is −11,000 m, and the horizon occluder's floor claims to be sound against it. CS-1568 cited Gardner et al. 2014's deepest Challenger Deep sounding. At its 95% limit, that sounding lies 25 m above −11,000 m if measured from mean sea level, and 9 m below it if measured from the ellipsoid. The abstract doesn't name the surface, and the full text couldn't be fetched automatically. Needs CS-1568, which adds the citation and the margin sentences this item may change.

## Done when

- The reference surface of Gardner et al. 2014's depth (mean sea level, a geoid, or the ellipsoid) is found in the paper's full text or another published source that states it, and recorded in `handbook/src/sources.ts` with the date it was read. If no source states it, say so plainly ("can't tell") and treat it as the ellipsoid, the worse case.
- If −11,000 m covers the 95% limit on that surface, the margin sentences in `Body.ts` and the handbook's architecture tab state the margin against it, and nothing else changes.
- If it doesn't, nothing in `Body.ts` changes here: a decision item for the owner restates the choice between keeping −11,000 m and deepening to −11,100 m (CS-1883's options A and B), with the margin each leaves.
- If the full text needs a sign-in or purchase, stop and ask the owner for a copy rather than working around it.
