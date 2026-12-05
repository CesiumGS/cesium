---
id: CS-1464
title: Picked positions from the depth buffer come out tens of millimeters short along the ray at about 50 m
kind: work
state: planned
created: 2026-11-27
project: CS-193
---

> **Proposal** (CS-686). Source: a host application placing its content in a local render root, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: picks feed snapping and measurement, and a millimeter-scale host notices. Size: small to medium. Decider: the executor for the fix; the owner if a precision contract changes. Filed: 2026-11-28.

`CorePick.position` and `anchorPosition`, read from the depth buffer, come out 20 to 38 mm short along the ray, toward the eye, at 47 to 62 m: 0.04 to 0.08 % of the distance. At the same pixel, `truePosition` is within 0.17 mm of the host's own point. The host's reading, unverified: an error of that size looks like half-float precision somewhere in the pick's depth path.

## Done when

- The cause is found: the depth target's format, the pick pass's readback, or the reconstruction from depth to position. The fix brings `position` to within a stated bound of `truePosition`, set by the depth format's precision at that distance and the reversed-Z mapping.
- A test with a known surface at 50 m checks the bound, and fails on today's code.
- The pick result's documentation states each field's accuracy, and says which to use for snapping and measurement.

## Note (2026-12-05, committed)

Committed into CS-819 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".
