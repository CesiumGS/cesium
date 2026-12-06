---
id: CS-1989
title: "An orthographic gallery example: dolly between perspective and orthographic, fit to bounds, plan, elevation and section views, with picking in each"
kind: work
state: planned
created: 2026-12-05
project: CS-628
needs: [CS-218]
---

> **Planned** by the owner on 2026-12-05: "also add a commited milestone for creating a gallery example for orthographic views (and adding orth views to other existing samples as appropriate)".

CS-218 builds the orthographic camera (`Camera.setOrthographic`, `CameraOrthographic`, `projectionFromOrthographicHeight`), `fitBounds` and the dolly between projections. No example shows them yet. CS-1160's check demos a gallery page that dollies from perspective to orthographic, fits bounds, orbits and picks in each projection; this example can be that page.

## Done when

- A gallery example dollies a scene from perspective to orthographic and back, fits the view to the scene's bounds or a picked object's, and offers plan, elevation and section views. The view's scale is shown in named units (meters per pixel, or a scale bar).
- Picking works in each projection, and level of detail, depth and translucency look right in orthographic.
- Its data is public, with its license checked and recorded before use, served from the setup store, never committed (`AGENTS.md`).
- The page follows the example rules: its `DESIGN.md`, a UX review on the real page, both themes, 380 px wide, keyboard only, reduced motion (the dolly jumps rather than animates) and a clean console. It uses the public API only; anything it has to reach past is recorded for the API review (CS-102).

## Not decided here

- How the orthographic camera, `fitBounds` and the dolly work: CS-218 and CS-1117. Orbit and other controllers: CS-1124 (`@cesium/navigation`); the example uses them once they land, and the core API until then.
- Which scene: chosen when the item starts.
