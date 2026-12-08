---
"@cesium/core": patch
---

Internal only: the helper that cross-checks Cesium IR's WebGL 2 output against naga (not part of the public API) now takes cesium-runtime's pinned naga build instead of the naga-wasm development dependency.
