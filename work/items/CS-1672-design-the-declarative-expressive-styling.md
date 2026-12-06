---
id: CS-1672
title: "Design: the declarative expressive styling language, a cesium-runtime front end bounded by construction and exact on the CPU and the GPU"
kind: work
state: planned
created: 2026-11-30
project: CS-190
needs: [CS-1671]
---

## Done when

- A design note in `docs/design/` specifies a declarative, expressive styling language as a cesium-runtime front end that lowers to its private tree (`docs/design/wgsl-input.md`, section 6):
  - **Survey first:** 3D Tiles styling, MapLibre's style expressions, CartoCSS, KHR_interactivity's node graphs and MaterialX graphs: what each expresses, how each is bounded, and what each leaves out. Sources dated.
  - **Semantics:** total functions, no unbounded loops or recursion, defined numeric behavior, and exact agreement between CPU and GPU evaluation for discrete results (`show`, filters, classes), so picks, culling by value ranges (CS-268) and labels read the same answer the GPU draws.
  - **Expressiveness:** what a style can say about points, lines, polygons, meshes and B-rep faces (CS-267), feature properties and metadata, time, camera distance and zoom, and how it composes and reuses parts.
  - **The security model:** what makes a style safe to accept from content without a GPU sandbox, and what limits (size, depth, evaluation cost) the runtime enforces.
  - **Migration:** how 3D Tiles styling, MapLibre styles and 1.x's styles map into it (CS-1644, CS-1170).
- Section 6.5 of `docs/design/wgsl-input.md` (Slang styles) is marked superseded by this note.
- Options with a recommendation, and decision items for the owner. The note settles none of them.

## Notes

The owner, 2026-11-30, answered A on CS-1671: content and third-party styling is declarative only; Slang and WGSL are for trusted code (engine authoring, a host application's own custom shaders). It replaces CS-1462's Slang styling and CS-1463's interpreter spike.

Not decided here: the engine's own shading (WGSL and Slang, CS-1458), host custom shaders (CS-1460), or shader trust for fetched content (CS-1587).

## Note (2026-12-05, KHR_interactivity for rules)

The owner, 2026-12-05, asked that `KHR_interactivity` be weighed as the form for the language's expression core and for rule conditions (`docs/design/conditional-content-and-motion.md`, section 4.2), not only surveyed: CS-1935 made it the form for application curvilinear functions, read by CS-59. The language's own syntax stays the owner's direction (CS-1850).
