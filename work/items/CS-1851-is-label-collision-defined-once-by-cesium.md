---
id: CS-1851
title: "Is label collision defined once by cesium-runtime rather than written by each viewer?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Collision as a stage: defined once by the runtime with its CPU form and reference vectors, run on the GPU by each viewer's one generic executor; folded into the pipeline design"
answered_at: 2026-12-05T07:58:59Z
answered_via: question-tool
answered_by: owner
---

## Question

Decision 2: is label collision a fixed kernel each viewer writes from the runtime's specification, rather than a kernel the runtime generates? Source: `docs/design/renderer-agnostic-output.md` (CS-1793, on main), section 10.

## Options

- Yes: a fixed kernel per viewer (recommended in the note).
- No: the runtime generates it.

## Answer (the owner, 2026-12-05)

Asked first: "we'd want consistency between viewers for how collision is handled, not make viewers reimplement a bunch of stuff that needs to stay in sync. what's the elegant way here to enable that such that each viewer can do this as efficiently as possible but not need to write undifferentiated code as much as possible?" Offered collision as just another stage of the styling pipeline, the owner answered: "yes, collision as a stage...wasn't that in the original plan anyway? things like collision, aggregation, etc.?" (it was: CS-1131, CS-1134 and CS-258's Q4 made collision a runtime stage). So the runtime defines each stage once (meaning, data layouts, reference vectors) and runs every stage on the CPU itself, which WebGL 2 and any viewer without a GPU path use as is. A viewer that wants the GPU writes one generic executor for the pipeline's representation, which runs every stage, collision included. No viewer writes per-stage code. Every executor reproduces the runtime's vectors within a stated tolerance. It folds into CS-1853. CS-1327 and CS-1328 wait on that design, and CS-1328 joins alpha.1's CS-1650 chain.
