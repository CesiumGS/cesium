---
id: CS-1620
title: Merge CS-56, the route compiler's tables (flatten's polygon as tables), which changes the flatten golden
kind: decision
state: done
created: 2026-11-29
project: CS-17
decider: owner
answer: "A. A. Merge it: It joins the next merge train with the new golden."
answered_at: 2026-11-30T03:35:02.908Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-56 into main? Under CS-1459's design (re-homed to CS-17), the route compiler's flatten polygon becomes tables read by three internal ops, with no public IR format: polygons share one pipeline per size bucket, lattices one per degree, and only the corridor compiles per shape. A swapped polygon of the same bucket rebuilds its route. It changes one golden, test/fixtures/transformGolden/flatten.json (your CS-980: a changed golden files a decision): its values, Jacobians, Hessians, parameter derivatives, intervals, Taylor bounds and curvature are unchanged bit for bit; only the program listing (370 to 536 equations) and the route records change. The irWgsl and irGlsl Lab cases pass against main. Done-when 5 moved to CS-1233.

Two rounds. The first review found two Importants (a swapped polygon kept the old route; the handbook said each polygon was a new pipeline), fixed in fix round 1, whose check found no Important. Costs for a 5-vertex polygon: WGSL up 16%, floats a draw up 18%, uniforms 32 to 84, with stated refusals past 1,024 rows. api/surface.txt is unchanged.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train with the new golden.
- B. B. Hold it: Nothing merges; flatten keeps one pipeline per polygon.

Recommended: A. Merge it. The golden's values are unchanged bit for bit; only the listing grows, as the new table form requires.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
