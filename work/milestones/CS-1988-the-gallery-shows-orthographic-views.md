---
id: CS-1988
title: The gallery shows orthographic views
kind: milestone
state: planned
created: 2026-12-05
project: CS-628
outcome: A gallery example shows the orthographic camera at work, and the existing examples where a plan, elevation or section view helps offer one.
done_when:
  - "c1: A gallery example shows the orthographic camera: a dolly between perspective and orthographic, fitting to bounds, plan, elevation and section views, and picking in each projection."
  - "c2: Each existing example where a plan, elevation or section view helps offers one, and the others are listed with the reason they don't."
constraints: [CS-1989 c1, CS-1990 c2]
check: "demo the orthographic example and each example that gained a view, on a fresh browser profile, in both themes and at 380 px wide"
---

> **Planned** by the owner on 2026-12-05: "also add a commited milestone for creating a gallery example for orthographic views (and adding orth views to other existing samples as appropriate)".

## Done when

The clauses, the check and each constraint's clause are in the front matter.

## Notes

- CS-218 builds the orthographic camera, `fitBounds` and the dolly between projections. CS-1160 (hosts drive orthographic and projective cameras) checks them with a demo of a gallery page, and CS-1989's example can be that page.
- Its release is alpha.1 (CS-530), with the camera: the owner chose "alpha.1, with the camera" on 2026-12-05.
