---
id: CS-1502
title: What bound do CS-90's partial horizon-occluder scales rest on?
kind: decision
state: done
created: 2026-11-28
project: CS-12
decider: owner
answer: A
answered_at: 2026-11-29T04:00:36.059Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-90's round 4 made partial horizon-occluder scales rest on each tile's bound less its geometric error. The code calls that error a nominal proxy, not a height bound (`terrainRefit.ts`), so a canyon the coarse mesh misses can be culled wrongly. What bound do partial scales rest on?

Raised by CS-90's round-4 scoped check, in orch-11's picking design note, on 2026-11-29. Asked by the chief of staff with the question tool.

## Options and recommendation

- A. Measured bounds only: publish a partial scale only from tiles with a measured bound (`soundError`), and fall back to the last completed walk where a tile has none. The cost in culling is stated and measured in Dyno.
- B. The nominal error with a 1.5× margin, stated as holding within the terrain's stated error.
- C. Completed walks only (round 2's rule, which the owner dropped).

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Measured bounds only (Recommended)".
