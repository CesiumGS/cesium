---
id: CS-1532
title: What sound bound does the horizon occluder cull from while terrain streams?
kind: decision
state: done
created: 2026-11-29
project: CS-12
decider: owner
answer: A
answered_at: 2026-11-29T16:08:09.532Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-90's partial walks can't be trusted while terrain streams. Terrain tiles carry no sound lower bound for what their descendants will draw, so neither nominal errors nor measured refits (which need all four children decoded) give a bound at the loaded edge. CS-1502 A (measured bounds only) therefore leaves a streaming view with no culling behind the horizon. What sound bound does the occluder cull from?

Raised by CS-90's fifth round's scoped check and orch-11's structural note, after the patch-chain guard, on 2026-11-29.

## Options and recommendation

- A. A sound floor from the body's stated lowest surface: a per-body constant, or a terrain source's declared minimum height, times the curvilinear map's exaggeration (about 12 km below sea level for Earth, 120 km under a ×10 map). It culls from the first tick. Walks only tighten it, and a walk's result counts only once it completes over a signature of loads under the cap. The cost is looser culling near the horizon until a walk settles, measured by CS-1527.
- B. Fetch refits early: request each loaded tile's children so a measured bound exists at the loaded edge.
- C. Completed walks only, with no culling behind the horizon while terrain streams.
- D. A nominal margin (the owner passed over it in CS-1502).

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Sound floor (Recommended)". This refines CS-1502 A, and CS-90's next round is a rework to it. CS-1474's merge answer stands for the reworked branch.

## Note (2026-11-29)

The owner kept Earth's floor at −11 km ("Keep −11 km"). The depth behind it gets a cited source in CS-1568.
