---
"@cesium/core": patch
---

Atmosphere lighting now reports once in `Engine.errors` when a view's eye is more than 12,000 m below its body's ellipsoid, naming the likely cause: content placed in raw engineering coordinates, not on the body.
