---
"@cesium/core": patch
---

@cesium/core now depends on earcut 3.0.2 (ISC license, pinned) to triangulate polygon fills for the vector path's fills. Nothing in the public API changes yet: polygons with holes are triangulated on the ellipsoid inside the engine, following its curvature to a chord tolerance, with a ring around a pole and a ring across the antimeridian handled, and their outlines become stroke lines that skip a tile's edges.
