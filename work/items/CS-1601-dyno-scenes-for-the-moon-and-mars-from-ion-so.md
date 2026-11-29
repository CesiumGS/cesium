---
id: CS-1601
title: Dyno scenes for the Moon and Mars from ion, so second-body content is measured and checked like Earth's
kind: work
state: planned
created: 2026-11-29
project: CS-195
---

> **Planned** by the owner on 2026-11-29 ("Yes, file it"), after a check found that Dyno's catalog has 16 scenes, all on Earth, so no run measures or checks content on another body.

The headless runner already resolves the owner's ion token (CS-1127), and the 2026-11-22 and 2026-11-23 nightlies streamed every ion dataset in the catalog. The Moon and Mars tilesets are on the owner's ion account: the Moon is asset 2684829, Mars 3644333. Mars loads on its own ellipsoid since CS-569.

## Done when

- `bench/suite/catalog/public.json` gains a Moon scene and a Mars scene from those assets, each with its datasets, camera paths and the areas it exercises (the body's ellipsoid and reference frame, lighting by that body's sun, refinement at orbit and at the surface).
- Both run headless with the token from CS-1127's rule, and each record names the body and the asset.
- Where 1.x can't draw a body, its scene says so as "not run" with the reason, as other one-sided scenes do, and 2.0's numbers stand alone.
- Image baselines for both are approved under CS-980's rule.
- The handbook's benchmark section lists them.
