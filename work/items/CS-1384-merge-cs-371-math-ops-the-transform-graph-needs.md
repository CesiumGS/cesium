---
id: CS-1384
title: Merge CS-371, math ops the transform graph needs
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: "A. A. Merge it: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh."
answered_at: 2026-11-25T21:13:41.167Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-371 into main? The transform graph's IR gains asinh, acosh, atanh, expm1, log1p and hypot, and % gains its parser, df64, residual and WGSL forms, each with float64, autodiff, interval, WGSL and GLSL emitter, df64 and residual forms and a stated accuracy.

Each op has conformance rows for ±0, ±∞ and NaN. Float32 forms are our own series with stated bounds (asinh 4, acosh 2, atanh 3, expm1 2, log1p 3, hypot 3 ulps, from exhaustive scans around every switch point), and the df64 claims (about 2 × 10⁻¹⁴, expm1 to 10⁻¹³ for |x| from 1 to 20, asinh, acosh and log1p to 10³⁴) are checked by running the shipped shader text through a new float32 simulator (test/shaderSim.ts). An Opus review found 4 Importants: the % residual miscounted wraps at large quotients in float32, asinh exceeded its stated bound, the df64 claims were untested and too tight, and the FORMAT.md change was an owner decision. All are fixed, and a scoped Opus check of the rounds found no new Important. The IR Lab on Apple Metal 3 found hypot NaN at zero on the GPU, from Metal's relaxed math rewriting a squared quotient; fixed with a clamp, and irWgsl and irGlsl pass 159 of 159 (run 2026-11-25T02-34-11-255Z-apple-metal-3; main's run 2026-11-24T23-00-38-806Z-apple-metal-3 had 147, every existing case unchanged). Owner path: packages/core/src/ir/FORMAT.md and the IR 0.1 schema, per your CS-1316 answer (keep the ops in 0.1, fix the doc): new vocabulary ops go into the current 0.x in place while experimental, a new minor version from 1.0, and expm1, log1p and hypot mean the mathematical function rounded to float64. Calls: no audit item for the relaxed-math rewrite of a squared quotient (the chief of staff's call, reversible), since log1p's series squares a quotient but is harmless in its range and the other forms square x, not a quotient; one is filed if a second case shows up. Follow-up filed: CS-1341 (df64 log, mul and div above 4.5 × 10³⁴). Checked by the orchestrator on the replay 79ec3d4b64 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh.
- B. B. Hold it: Nothing merges; the transform graph keeps its current vocabulary.

Recommended: A. Merge it. It meets the done-when, every finding is fixed, and the GPU readback passes on both routes.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
