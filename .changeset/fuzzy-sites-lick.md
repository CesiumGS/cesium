---
"@cesium/core": patch
"@cesium/measure": patch
---

An orthographic camera by its height that fits each view's aspect (`Camera.setOrthographic`, `projectionFromOrthographicHeight`), experimental; in an orthographic view, 3D Tiles' dynamic screen-space error is off, so tiles refine the same at every distance. `sampleSegment` and `DrawnCurve.samples` refuse a screen with a field of view of 0 (an orthographic view's) by name: give `toleranceMeters` there.
