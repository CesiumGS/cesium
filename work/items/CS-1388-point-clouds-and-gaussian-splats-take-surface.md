---
id: CS-1388
title: Point clouds and Gaussian splats take surface projections
kind: work
state: planned
created: 2026-11-25
project: CS-190
needs: [CS-1334, CS-655, CS-276, CS-277]
---

> **Committed by the owner (2026-11-25), through CS-654's Q3 answer: "Before beta.1 (Recommended)".** Source: CS-654's design and plan (the surface projection design), relayed by orch-11 on 2026-11-25. Splats can't take closed-mesh classification on the chosen path (closed meshes classify by a raster parity count against the prepass, and splats aren't in it), so that part is a stated difference from 1.x; marks, shapes and boxes fit.

## Done when

- Point clouds take surface projections, classification included, at 1.x parity (the gallery's point-cloud classification example matches).
- Gaussian splats take the projections that fit the receiver path (marks, shapes, boxes), and closed-mesh classification of splats is listed as a difference from 1.x.
- Each is checked in Dyno's Lab against its baseline, cited by run ID.
