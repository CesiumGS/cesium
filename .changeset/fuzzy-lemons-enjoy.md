---
"@cesium/core": patch
---

Engine.create resolves once the pipelines a first frame draws with are ready; the pipelines for lines, point sets, instances, patch draws and translucency compile after it, and content that needs one appears once it is made.
