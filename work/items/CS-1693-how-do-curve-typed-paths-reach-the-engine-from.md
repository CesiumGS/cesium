---
id: CS-1693
title: "How do curve-typed paths reach the engine from feature sources: a curve column in FeatureBatch, or rows from cesium-runtime?"
kind: decision
state: planned
created: 2026-11-30
project: CS-190
decider: owner
---

## Question

From CS-1461's design (`docs/design/vector-seam.md`, section 13). `FeatureBatch` has no curve type, so today only the B-rep form carries curve pieces. A feature source with curves (arcs, Béziers) needs one of these. `FeatureBatch` changes `api/surface.txt` in CS-261's V4.

## Options and recommendation

- A. A curve column in `FeatureBatch`: typed pieces per path, so any source can hand curves to the engine's record builder (CS-1681: records are built in the engine's jobs).
- B. Rows from cesium-runtime: curve-carrying sources go through the runtime, whose output-primitive rows carry typed pieces once section 3's proposed addition is adopted.
- C. Decide when the first curve-carrying feature source is planned.

Recommended: none yet; the design left it open. The chief of staff leans C, since no planned feature source carries curves today. Non-blocking, for the digest.

## Answer

Open.
