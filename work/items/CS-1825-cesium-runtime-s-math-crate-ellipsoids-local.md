---
id: CS-1825
title: "cesium-runtime's math crate: ellipsoids, local frames and the math module, with a vector record that 2.0's TypeScript is checked against"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1821]
claimed_by: orch-11-CS-1825
---

> **Source:** CS-1783's design, `docs/design/cesium-runtime-shared-math.md`, section 12, with the owner's answers on 2026-12-05.

## Done when

- One math crate in cesium-runtime holds ellipsoid conversions (with 2.0's height correction) and local frames, using pxfm for transcendentals, used inside the runtime's jobs.
- A vector record the runtime writes checks 2.0's TypeScript math against it in 2.0's tests, and a difference fails naming the function and input.

## Result note

The first done-when, "used inside the runtime's jobs", holds so far for the elementary functions only (the style tree's jobs use them). No job uses the ellipsoid or local frames yet: the decoded tile's float64 origin and the job types are CS-1795's (the source framework), then CS-1796's (the client tiler).

## Calls

- Proposed to the main session: add CS-1825 to CS-1795's `needs`, so a job wires the ellipsoid in. (CS-1795's file is not edited here.)
- `NoConvergence` stays a refusal only for finite input that fails to settle in 64 steps. A non-finite input still returns `Ok` with NaN, as 2.0's TypeScript does, because the record holds that behavior bit for bit; the doc now says so and tells callers to check finiteness (reversible).
