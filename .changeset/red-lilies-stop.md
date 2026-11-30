---
"@cesium/core": patch
---

Flatten polygons whose edge counts round up to the same power of two now share one compiled route and pipeline, so adding another polygon of the same size no longer compiles a shader. A polygon of more than 1,024 vertices is drawn by a fit instead of a compiled route.
