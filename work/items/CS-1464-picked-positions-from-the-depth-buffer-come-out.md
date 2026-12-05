---
id: CS-1464
title: Picked positions from the depth buffer come out tens of millimeters short along the ray at about 50 m
kind: work
state: done
created: 2026-11-27
project: CS-193
claimed_by: orch-11-CS-1464
---

> **Proposal** (CS-686). Source: a host application placing its content in a local render root, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: picks feed snapping and measurement, and a millimeter-scale host notices. Size: small to medium. Decider: the executor for the fix; the owner if a precision contract changes. Filed: 2026-11-28.

`CorePick.position` and `anchorPosition`, read from the depth buffer, come out 20 to 38 mm short along the ray, toward the eye, at 47 to 62 m: 0.04 to 0.08 % of the distance. At the same pixel, `truePosition` is within 0.17 mm of the host's own point. The host's reading, unverified: an error of that size looks like half-float precision somewhere in the pick's depth path.

## Done when

- The cause is found: the depth target's format, the pick pass's readback, or the reconstruction from depth to position. The fix brings `position` to within a stated bound of `truePosition`, set by the depth format's precision at that distance and the reversed-Z mapping.
- A test with a known surface at 50 m checks the bound, and fails on today's code.
- The pick result's documentation states each field's accuracy, and says which to use for snapping and measurement.

## Note (2026-12-05, committed)

Committed into CS-819 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".

## Resolution (2026-12-05)

The cause was neither the depth format nor half floats: the depth target is depth32float, read as float32. The pick pass (`packages/core/src/shaders/pick.slang`) loaded multisample 0's depth, and WebGPU's standard 4× pattern puts sample 0 0.125 px left of and 0.375 px above the pixel's center, while the position is placed on the ray through the center. On a surface sloped along the view, that depth belongs to a point 0.4 px away. In a 1920 × 1080 view, that came to 11 mm at 50 m on a plane turned 45°, 19.5 mm at 50 m turned 60°, and 38.4 mm at 62 m turned 70°: the host's range. Whether it lands short or long depends on which way the surface slopes in the image.

The fix: the pick pass writes all four samples' depths and which hold sample 0's feature; `pixelCenterDepth` (`packages/core/src/render/view/pickDepth.ts`) fits the depth at the center from them (the mean of four, the plane through three). `test/pickDepthCenter.test.ts` checks planes at 47 to 62 m, turned 0° to 70°, against the analytic intersection, from float32-rounded depths: within 4 × 2⁻²⁴ of the distance (12 µm at 50 m); the errors seen are 0.1 to 2.4 µm. That bound is the reconstruction's from what the depth buffer holds; the GPU's float32 vertex transform and depth interpolation are not modeled. The review found that one feature ID is not one surface: a terrain or photogrammetry tile hides part of itself behind a ridge or a wall, and a fit across that depth step put the point in the air (2857 m for a ridge at 2000 m over a valley at 5000 m). So the fit falls back to sample 0's depth where four samples are off one plane (|d0 + d3 − d1 − d2| over 2⁻¹⁶ of the largest depth: the four float32 roundings make at most 4 × 2⁻²⁴, and the rest is room for the GPU's interpolation, whose residuals a naive float32 model puts near 2⁻²¹ on ordinary triangles and up to about 2⁻¹⁵ on ones spanning the view; a step of 50 m over 50.02 m across one sample is about 2⁻¹¹, and a false fallback is harmless, as it is sample 0's depth), and wherever it would move the distance along the view more than 2⁻⁹ of sample 0's (a step split two and two by a straight edge, or across two or three samples, is a plane to the samples). The re-check found that guard was first relative to the reverse-Z depth, which bounds the distance only under a perspective: with `projectionFromOrthographic`, depth is affine in distance, and a wall at 100 m over a street at 130 m (near 0, far 10 km), split two and two, came out at 115 m. The guard now converts sample 0's depth and the fit to distances through the projection's own mapping (`lensDistance`, with the pick's lens passed in), so the bound holds for both; `test/pickDepthCenter.test.ts` checks that probe and a sloped plane under an orthographic. Under a perspective, 2⁻⁹ still covers surfaces turned up to about 83° at 1080 rows with the default field of view, 80° at 720, and 70° at about 360 rows. Three samples use the plane through them under the same check rather than sample 0 alone, so feature edges keep the fix. `CorePick.position`'s documentation states the accuracy per case: on one triangle, the 4 × 2⁻²⁴ bound under a perspective (the reconstruction's precision, not accuracy against the content), with a fallback where the GPU's rounding puts the samples off one plane; at an edge, a crease or a surface nearly edge-on, up to the surface's change over 0.4 px; at a detected step, the depth of the surface sample 0 saw, on the center's ray (off that surface by its slope over 0.4 px, or by the whole step where the center's ray meets the other one); an undetected step, between the two surfaces, at most 2⁻⁹ of sample 0's distance from it, about 2⁻⁹ of the distance off. The documentation also names `truePosition` for snapping and measurement.
