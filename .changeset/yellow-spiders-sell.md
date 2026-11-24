---
"@cesium/core": patch
---

Terrain: the level-0 tiles of Cesium World Terrain no longer light with their own vertex normals, which describe the coarse mesh and put sunlit ice, such as East Antarctica from far out, in shadow and drawn as ocean. They use the ellipsoid's up.
