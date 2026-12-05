---
id: CS-791
title: Per-draw center constants on the route compiler's generic evaluator are measured against the old Float64Array loop
kind: work
state: planned
created: 2026-11-21
project: CS-17
needs: [CS-53]
touches: [bench/**, packages/core/src/transform/**, packages/core/src/ir/**]
---

CS-53 replaced the per-draw center constants' Float64Array loop with the route compiler's generic evaluator (then called Cesium IR's). The numbers are pinned bit for bit, but the cost per draw wasn't measured.

**Proposal** (CS-686). Source: CS-53's report, relayed by orch-11, 2026-11-21. Why now: per-draw constants run every tick for every draw, so a slower evaluator costs time in every scene. Rough size: small. Decider: the executor. If the generic evaluator is clearly slower, a fix comes back as a proposal with the numbers, not in this item. Filed: 2026-11-21.

## Done when

- A Dyno measurement compares the per-draw center constants on main against the commit before CS-53, on the same scenes and draw counts, with run IDs cited and noise stated.
- The result says faster, slower or can't tell, per scene. "Can't tell" is an acceptable answer.
- The result is recorded as the baseline for asking CS-1535 again: whether the route compiler moves into cesium-runtime's tree once per-draw centers through WebAssembly are no slower.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C). This measurement is also the baseline for asking CS-1535 again.

## Note (2026-12-05, committed)

Committed into CS-473 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
