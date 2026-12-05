---
id: CS-1821
title: "Does cesium-runtime hold one geospatial math crate of its own, and how do viewers' own math and it agree?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: one crate, viewers checked (Recommended)"
answered_at: 2026-12-05T07:26:40Z
answered_via: question-tool
answered_by: owner
---

## Question

The runtime's jobs need ellipsoid conversions, local frames, geodesics and projections. Should they live in one crate, and should viewers call it or keep their own math checked against it? (11.1) Source: `docs/design/cesium-runtime-shared-math.md` (CS-1783, on main), section 11.

## Options

- A. One math crate in the runtime, used inside its jobs; each viewer keeps its own per-call math, checked against the runtime by a shared vector record.
- B. A, and 2.0's per-call math calls the runtime's WebAssembly synchronously, after a Dyno measurement.
- C. No shared crate.

## Answer (the owner, 2026-12-05)

Asked first: "Would there be performance implications of having that shared math library across all viewers? We can put PROJ in there, too big, but maybe shared math?" Told that inside the runtime it costs nothing, and that the cost is only in per-call crossings from a viewer (hence A keeps each viewer's own per-call math), the owner chose "A: one crate, viewers checked (Recommended)".
