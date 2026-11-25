---
id: CS-1413
title: "Spike: what bit-for-bit transcendentals cost across Cesium IR's evaluators, and how others do it"
kind: work
state: planned
created: 2026-11-25
project: CS-10
---

> **Planned at the owner's word (2026-11-25).** Asked whether every CPU evaluator of Cesium IR must agree bit for bit on transcendental functions, the owner said: "i think we need a spike here, how much slower is bit for bit everywhere? what external examples do we have here to show us best paths forward? i know beyond all reason, for example, does a bunch of bit accurate stuff for its multiplayer synchronization approach. check it out". A research pass on external examples is in the chief of staff's notes, and its findings are added to this item when they land.

## Done when

- For sin, cos, tan, exp, log, pow and atan2, in float32 and float64, the spike measures, in Dyno and cited by run ID: a correctly rounded library (for example CORE-MATH or RLIBM) against the platform's libm in Rust, natively and as WebAssembly; the TypeScript evaluator calling that WebAssembly against `Math`; and throughput on a realistic style workload, call overhead included.
- It reports how often today's evaluators disagree, and whether a threshold test on a transcendental flips between them.
- It recommends an answer to the owner's open question, with the costs, and names any new dependency it would need.
