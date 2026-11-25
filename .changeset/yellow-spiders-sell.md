---
"@cesium/core": patch
---

Terrain: level-0 terrain tiles (Cesium World Terrain's, for one) no longer light with their own vertex normals, which describe the coarse mesh and put sunlit ice, such as East Antarctica from far out, in shadow and drawn as ocean. They use the ellipsoid's up.
