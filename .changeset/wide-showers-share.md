---
"@cesium/core": patch
"@cesium/ui": patch
---

A new debug view, `View.debug = "cascade"` (and `&debug=cascade` in the viewer's URL), tints the shading by the sun's shadow cascade each point reads, for looking into shadow artifacts. Nothing else that is drawn changes.
