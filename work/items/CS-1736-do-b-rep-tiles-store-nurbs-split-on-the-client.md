---
id: CS-1736
title: Do B-rep tiles store NURBS split on the client, or pre-split Bézier patches? (CS-576)
kind: decision
state: done
created: 2026-12-02
project: CS-193
decider: owner
answer: "Either, per entry (Recommended): C: the tiler picks NURBS or B\u00e9zier per entry by what saves time; the client's split is the direct one."
answered_at: 2026-12-03T03:12:44Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-576's spike (Lab run 2026-12-01T06-29-12-623Z-apple-metal-3, `brepStorage`, seven models from NIST through Open CASCADE, plus SMLib solids). Compressed bytes, NURBS against pre-split Bézier: 0.50 to 0.52 on the B-spline-heavy parts (FTC-10, CTC-05), 0.75 to 0.77 on FTC-06, Plate and Flange, 0.94 on Dome, 1.02 on FTC-11. Decoding NURBS plus the split costs 3 to 8 times Bézier's decode with the direct split, and 4 to 41 times with the engine's split. GPU tessellation is the same either way. Where NURBS saves bytes, the direct split costs less than the transfer it saves on links slower than about 100 to 575 Mbit/s (Dome about 60, FTC-11 never). One run, one machine: precision, not accuracy.

## Options and recommendation

- A. Pre-split Bézier patches (today's draft).
- B. NURBS, split on load with the direct split, with the split's output charged to the content budget.
- C. Either, chosen per entry by the tiler, with the direct split as the client's path.

Recommended (orch-11): C.

## Answer

C, in the front matter. CS-304 follows the answer.
