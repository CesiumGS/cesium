---
id: CS-1990
title: Existing examples gain an orthographic view where it helps
kind: work
state: planned
created: 2026-12-05
project: CS-628
needs: [CS-218]
---

> **Planned** by the owner on 2026-12-05: "also add a commited milestone for creating a gallery example for orthographic views (and adding orth views to other existing samples as appropriate)".

Several existing examples in `examples/` show content that people read in plan, elevation or section: CAD-style solids with a view cube (`csg`), section caps (`clipping`), b-reps (`brep-first-look`), mesh editing (`mesh-editing`) and a design on the globe (`design-globe`). Once CS-218's orthographic camera lands, those views should be one click away where they help.

## Done when

- Each existing example is reviewed for an orthographic view. Where a plan, elevation or section view helps the example's story, it offers one, through CS-218's public API, and its `DESIGN.md` says so. A view cube's faces (in `csg`) snap to orthographic views.
- The examples left as they are are listed in this item with the reason.
- Each changed page passes the example rules again: both themes, 380 px wide, keyboard only, reduced motion and a clean console.

## Not decided here

- The orthographic camera itself: CS-218. Its own gallery example: CS-1989.
- Moving the examples into Sandcastle: CS-631. If an example has moved by then, the view is added in its Sandcastle form.
